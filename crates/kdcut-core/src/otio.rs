use serde_json::{json, Value};

const MAX_OTIO_BYTES: usize = 8 * 1024 * 1024;

fn rate_parts(fps: f64) -> f64 {
    if (fps - 23.976).abs() < 0.001 {
        return 24000.0 / 1001.0;
    }
    if (fps - 29.97).abs() < 0.001 {
        return 30000.0 / 1001.0;
    }
    if (fps - 59.94).abs() < 0.001 {
        return 60000.0 / 1001.0;
    }
    if fps.is_finite() && fps > 0.0 {
        fps.round()
    } else {
        30.0
    }
}

fn rational(seconds: f64, fps: f64) -> Value {
    let rate = rate_parts(fps);
    json!({
        "OTIO_SCHEMA": "RationalTime.1",
        "value": (seconds * rate).round(),
        "rate": rate
    })
}

fn time_range(start: f64, duration: f64, fps: f64) -> Value {
    json!({
        "OTIO_SCHEMA": "TimeRange.1",
        "start_time": rational(start, fps),
        "duration": rational(duration, fps)
    })
}

fn file_name_only(name: &str) -> String {
    name.rsplit(['/', '\\']).next().unwrap_or(name).to_string()
}

fn snapshot_fps(snapshot: &Value) -> f64 {
    snapshot
        .get("frameRate")
        .and_then(Value::as_f64)
        .filter(|fps| fps.is_finite() && *fps > 0.0)
        .unwrap_or(30.0)
}

pub fn export_otio_json(snapshot_json: &str) -> Result<String, String> {
    let snapshot: Value =
        serde_json::from_str(snapshot_json).map_err(|_| "Invalid project snapshot.".to_string())?;
    let fps = snapshot_fps(&snapshot);
    let assets = snapshot
        .get("assets")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let clips = snapshot
        .get("clips")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let tracks = snapshot
        .get("tracks")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let markers = snapshot
        .get("markers")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let track_values: Vec<Value> = tracks
        .iter()
        .map(|track| {
            let track_id = track.get("id").and_then(Value::as_str).unwrap_or("");
            let mut track_clips: Vec<&Value> = clips
                .iter()
                .filter(|clip| {
                    clip.get("trackId").and_then(Value::as_str) == Some(track_id)
                        && clip.get("kind").and_then(Value::as_str) != Some("text")
                        && clip.get("kind").and_then(Value::as_str) != Some("generated")
                })
                .collect();
            track_clips.sort_by(|a, b| {
                let left = a.get("start").and_then(Value::as_f64).unwrap_or(0.0);
                let right = b.get("start").and_then(Value::as_f64).unwrap_or(0.0);
                left.partial_cmp(&right).unwrap_or(std::cmp::Ordering::Equal)
            });
            let mut children = Vec::new();
            let mut cursor = 0.0;
            for clip in track_clips {
                let start = clip.get("start").and_then(Value::as_f64).unwrap_or(0.0);
                let duration = clip.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
                let trim_in = clip.get("trimIn").and_then(Value::as_f64).unwrap_or(0.0);
                let trim_out = clip.get("trimOut").and_then(Value::as_f64).unwrap_or(trim_in + duration);
                if start > cursor + 1e-6 {
                    children.push(json!({
                        "OTIO_SCHEMA": "Gap.1",
                        "name": "Gap",
                        "source_range": time_range(0.0, start - cursor, fps)
                    }));
                }
                let asset_name = clip
                    .get("assetId")
                    .and_then(Value::as_str)
                    .and_then(|id| assets.iter().find(|asset| asset.get("id").and_then(Value::as_str) == Some(id)))
                    .and_then(|asset| asset.get("name").and_then(Value::as_str))
                    .or_else(|| clip.get("name").and_then(Value::as_str))
                    .unwrap_or("clip");
                children.push(json!({
                    "OTIO_SCHEMA": "Clip.1",
                    "name": clip.get("name").and_then(Value::as_str).unwrap_or("clip"),
                    "source_range": time_range(trim_in, (trim_out - trim_in).max(0.0), fps),
                    "media_reference": {
                        "OTIO_SCHEMA": "ExternalReference.1",
                        "target_url": file_name_only(asset_name)
                    }
                }));
                cursor = start + duration;
            }
            json!({
                "OTIO_SCHEMA": "Track.1",
                "name": track.get("name").and_then(Value::as_str).unwrap_or("Track"),
                "kind": if track.get("kind").and_then(Value::as_str) == Some("audio") { "Audio" } else { "Video" },
                "children": children
            })
        })
        .collect();

    let marker_values: Vec<Value> = markers
        .iter()
        .map(|marker| {
            json!({
                "OTIO_SCHEMA": "Marker.2",
                "name": marker.get("label").and_then(Value::as_str).unwrap_or("Marker"),
                "marked_range": time_range(marker.get("time").and_then(Value::as_f64).unwrap_or(0.0), 0.0, fps),
                "color": marker.get("color").and_then(Value::as_str).unwrap_or("#ff6b4a")
            })
        })
        .collect();

    Ok(json!({
        "OTIO_SCHEMA": "Timeline.1",
        "name": snapshot.get("projectName").and_then(Value::as_str).unwrap_or("Untitled project"),
        "global_start_time": rational(0.0, fps),
        "tracks": {
            "OTIO_SCHEMA": "Stack.1",
            "name": "tracks",
            "children": track_values,
            "markers": marker_values
        },
        "metadata": {
            "kdcut": {
                "frameRate": fps,
                "width": snapshot.get("width").and_then(Value::as_u64).unwrap_or(1280),
                "height": snapshot.get("height").and_then(Value::as_u64).unwrap_or(720)
            }
        }
    })
    .to_string())
}

fn seconds_of(value: Option<&Value>, fallback_rate: f64) -> f64 {
    let Some(rec) = value.and_then(Value::as_object) else {
        return 0.0;
    };
    let rate = rec
        .get("rate")
        .and_then(Value::as_f64)
        .filter(|rate| *rate > 0.0)
        .unwrap_or(fallback_rate);
    let frames = rec.get("value").and_then(Value::as_f64).unwrap_or(0.0);
    frames / rate
}

pub fn import_otio_json(text: &str) -> Result<String, String> {
    if text.len() > MAX_OTIO_BYTES {
        return Err("This timeline file is too large.".into());
    }
    let root: Value = serde_json::from_str(text)
        .map_err(|_| "This timeline file is not valid JSON.".to_string())?;
    if root.get("OTIO_SCHEMA").and_then(Value::as_str) != Some("Timeline.1") {
        return Err("This file is not an OpenTimelineIO timeline.".into());
    }
    let stack = root.get("tracks").cloned().unwrap_or(json!({}));
    let children = stack
        .get("children")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let meta = root.pointer("/metadata/kdcut");
    let fps = meta
        .and_then(|item| item.get("frameRate"))
        .and_then(Value::as_f64)
        .unwrap_or(30.0);
    let mut tracks = Vec::new();
    let mut clips = Vec::new();
    let mut assets: Vec<Value> = Vec::new();

    for (track_index, child) in children.iter().enumerate() {
        if child.get("OTIO_SCHEMA").and_then(Value::as_str) != Some("Track.1") {
            continue;
        }
        let audio = child.get("kind").and_then(Value::as_str) == Some("Audio");
        let track_id = format!(
            "track_{}_{}",
            if audio { "audio" } else { "video" },
            track_index
        );
        tracks.push(json!({
            "id": track_id,
            "kind": if audio { "audio" } else { "video" },
            "name": child.get("name").and_then(Value::as_str).unwrap_or("Track")
        }));
        let mut cursor = 0.0;
        let items = child
            .get("children")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        for (clip_index, item) in items.iter().enumerate() {
            let schema = item
                .get("OTIO_SCHEMA")
                .and_then(Value::as_str)
                .unwrap_or("");
            let duration = seconds_of(item.pointer("/source_range/duration"), fps);
            if schema == "Gap.1" {
                cursor += duration;
                continue;
            }
            if schema != "Clip.1" {
                continue;
            }
            let start = seconds_of(item.pointer("/source_range/start_time"), fps);
            let file_name = file_name_only(
                item.pointer("/media_reference/target_url")
                    .and_then(Value::as_str)
                    .or_else(|| item.get("name").and_then(Value::as_str))
                    .unwrap_or("clip"),
            );
            let asset_id = if let Some(existing) = assets
                .iter()
                .find(|asset| asset.get("name").and_then(Value::as_str) == Some(file_name.as_str()))
            {
                existing
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("asset")
                    .to_string()
            } else {
                let id = format!("asset_{}", assets.len());
                assets.push(json!({
                    "id": id,
                    "name": file_name,
                    "kind": if audio { "audio" } else { "video" },
                    "mimeType": if audio { "audio/wav" } else { "video/mp4" },
                    "duration": start + duration,
                    "size": 0
                }));
                id
            };
            clips.push(json!({
                "id": format!("clip_{track_index}_{clip_index}"),
                "trackId": track_id,
                "assetId": asset_id,
                "kind": if audio { "audio" } else { "video" },
                "name": item.get("name").and_then(Value::as_str).unwrap_or("clip"),
                "start": cursor,
                "duration": duration,
                "trimIn": start,
                "trimOut": start + duration,
                "volume": 1,
                "opacity": 1
            }));
            cursor += duration;
        }
    }

    if tracks.is_empty() {
        return Err("This timeline has no tracks.".into());
    }

    let mut markers = Vec::new();
    if let Some(list) = stack.get("markers").and_then(Value::as_array) {
        for (index, item) in list.iter().enumerate() {
            markers.push(json!({
                "id": format!("marker_{index}"),
                "time": seconds_of(item.pointer("/marked_range/start_time"), fps),
                "label": item.get("name").and_then(Value::as_str).unwrap_or("Marker"),
                "color": item.get("color").and_then(Value::as_str).unwrap_or("#ff6b4a")
            }));
        }
    }

    Ok(json!({
        "version": 1,
        "projectName": root.get("name").and_then(Value::as_str).unwrap_or("Imported timeline"),
        "width": meta.and_then(|item| item.get("width")).and_then(Value::as_u64).unwrap_or(1280),
        "height": meta.and_then(|item| item.get("height")).and_then(Value::as_u64).unwrap_or(720),
        "assets": assets,
        "clips": clips,
        "tracks": tracks,
        "markers": markers,
        "frameRate": fps
    })
    .to_string())
}

fn pad(value: u32, size: usize) -> String {
    format!("{value:0size$}")
}

fn edl_time(seconds: f64, fps: f64) -> String {
    let rate = rate_parts(fps);
    let rounded = rate.round().max(1.0) as u32;
    let total = (seconds * rate).round() as u32;
    let ff = total % rounded;
    let whole = total / rounded;
    format!(
        "{}:{}:{}:{}",
        pad(whole / 3600, 2),
        pad((whole / 60) % 60, 2),
        pad(whole % 60, 2),
        pad(ff, 2)
    )
}

pub fn export_edl_text(snapshot_json: &str) -> Result<String, String> {
    let snapshot: Value =
        serde_json::from_str(snapshot_json).map_err(|_| "Invalid project snapshot.".to_string())?;
    let fps = snapshot_fps(&snapshot);
    let tracks = snapshot
        .get("tracks")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let video_id = tracks
        .iter()
        .find(|track| track.get("kind").and_then(Value::as_str) == Some("video"))
        .and_then(|track| track.get("id").and_then(Value::as_str))
        .unwrap_or("");
    let clips = snapshot
        .get("clips")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut video_clips: Vec<&Value> = clips
        .iter()
        .filter(|clip| {
            clip.get("trackId").and_then(Value::as_str) == Some(video_id)
                && matches!(
                    clip.get("kind").and_then(Value::as_str),
                    Some("video") | Some("image")
                )
        })
        .collect();
    video_clips.sort_by(|a, b| {
        let left = a.get("start").and_then(Value::as_f64).unwrap_or(0.0);
        let right = b.get("start").and_then(Value::as_f64).unwrap_or(0.0);
        left.partial_cmp(&right)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut lines = vec![
        format!(
            "TITLE: {}",
            snapshot
                .get("projectName")
                .and_then(Value::as_str)
                .unwrap_or("Untitled project")
        ),
        "FCM: NON-DROP FRAME".into(),
        String::new(),
    ];
    for (index, clip) in video_clips.iter().enumerate() {
        let start = clip.get("start").and_then(Value::as_f64).unwrap_or(0.0);
        let duration = clip.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
        let trim_in = clip.get("trimIn").and_then(Value::as_f64).unwrap_or(0.0);
        let trim_out = clip
            .get("trimOut")
            .and_then(Value::as_f64)
            .unwrap_or(trim_in + duration);
        lines.push(format!(
            "{}  AX       V     C        {} {} {} {}",
            pad((index + 1) as u32, 3),
            edl_time(trim_in, fps),
            edl_time(trim_out, fps),
            edl_time(start, fps),
            edl_time(start + duration, fps)
        ));
        lines.push(format!(
            "* FROM CLIP NAME: {}",
            file_name_only(clip.get("name").and_then(Value::as_str).unwrap_or("clip"))
        ));
    }
    Ok(format!("{}\n", lines.join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(fps: f64) -> String {
        json!({
            "version": 1,
            "projectName": "Cut",
            "width": 1280,
            "height": 720,
            "frameRate": fps,
            "assets": [{ "id": "a1", "name": "take.mp4", "kind": "video", "mimeType": "video/mp4", "duration": 10, "size": 12 }],
            "tracks": [{ "id": "v1", "kind": "video", "name": "V1" }],
            "clips": [{
                "id": "c1", "trackId": "v1", "assetId": "a1", "kind": "video", "name": "take.mp4",
                "start": 1.0, "duration": 2.0, "trimIn": 0.5, "trimOut": 2.5, "volume": 1, "opacity": 1
            }],
            "markers": [{ "id": "m1", "time": 1.0, "label": "In", "color": "#fff" }]
        })
        .to_string()
    }

    #[test]
    fn otio_roundtrip_keeps_gap_range_and_marker() {
        for fps in [24.0, 25.0, 30.0, 29.97] {
            let exported = export_otio_json(&sample(fps)).unwrap();
            assert!(!exported.contains("/home/"));
            let imported: Value =
                serde_json::from_str(&import_otio_json(&exported).unwrap()).unwrap();
            assert_eq!(imported["tracks"].as_array().unwrap().len(), 1);
            assert_eq!(imported["clips"].as_array().unwrap().len(), 1);
            assert!((imported["clips"][0]["start"].as_f64().unwrap() - 1.0).abs() < 0.05);
            assert!((imported["clips"][0]["trimIn"].as_f64().unwrap() - 0.5).abs() < 0.05);
            assert_eq!(imported["markers"].as_array().unwrap().len(), 1);
        }
    }

    #[test]
    fn rejects_malformed_otio() {
        assert!(import_otio_json("not json").is_err());
        assert!(import_otio_json("{\"OTIO_SCHEMA\":\"Nope\"}").is_err());
    }

    #[test]
    fn edl_lists_clip_names_without_paths() {
        let edl = export_edl_text(&sample(30.0)).unwrap();
        assert!(edl.contains("TITLE: Cut"));
        assert!(edl.contains("take.mp4"));
    }
}
