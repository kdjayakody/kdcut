use serde::Serialize;

use crate::model::{TimelineClip, TimelineState, Track};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSegment {
    pub index: u32,
    pub start: f64,
    pub end: f64,
    pub key: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartSegment {
    pub start: f64,
    pub end: f64,
    pub mode: String,
    pub reason: String,
}

fn hash_key(value: &str) -> String {
    let mut hash: u32 = 2166136261;
    for byte in value.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(16777619);
    }
    format!("{hash:x}")
}

pub fn segment_content_key(
    clips: &[TimelineClip],
    tracks: &[Track],
    start: f64,
    end: f64,
) -> String {
    let mut affecting: Vec<String> = clips
        .iter()
        .filter(|clip| clip.start < end && clip.end() > start)
        .map(|clip| serde_json::to_string(clip).unwrap_or_default())
        .collect();
    affecting.sort();
    let track_state = tracks
        .iter()
        .map(|track| {
            format!(
                "{}:{}:{}",
                track.id,
                i32::from(track.hidden.unwrap_or(false)),
                i32::from(track.muted.unwrap_or(false))
            )
        })
        .collect::<Vec<_>>()
        .join("|");
    hash_key(&format!(
        "{start:.3}:{end:.3}:{track_state}:{}",
        affecting.join(";")
    ))
}

pub fn plan_render_segments(
    state: &TimelineState,
    start: f64,
    end: f64,
    segment_seconds: f64,
) -> Vec<RenderSegment> {
    let step = if segment_seconds > 0.0 {
        segment_seconds
    } else {
        1.0
    };
    let mut segments = Vec::new();
    let mut time = start;
    let mut index = 0;
    while time < end - 1e-6 {
        let seg_end = (time + step).min(end);
        segments.push(RenderSegment {
            index,
            start: time,
            end: seg_end,
            key: segment_content_key(&state.clips, &state.tracks, time, seg_end),
        });
        time = seg_end;
        index += 1;
    }
    segments
}

fn clip_needs_render(clip: &TimelineClip) -> Option<&'static str> {
    if matches!(
        clip.kind,
        crate::model::ClipKind::Text
            | crate::model::ClipKind::Image
            | crate::model::ClipKind::Generated
    ) {
        return Some("composited layer");
    }
    if clip.reversed.unwrap_or(false) {
        return Some("reversed clip");
    }
    if clip.speed.unwrap_or(1.0) != 1.0 {
        return Some("speed change");
    }
    if clip.opacity < 0.999 {
        return Some("opacity");
    }
    if clip.scale.unwrap_or(1.0) != 1.0 || clip.rotation.unwrap_or(0.0) != 0.0 {
        return Some("transform");
    }
    if clip.crop.is_some() || clip.keyframes.is_some() {
        return Some("effect");
    }
    if clip.fade_in.unwrap_or(0.0) > 0.0 || clip.fade_out.unwrap_or(0.0) > 0.0 {
        return Some("fade");
    }
    None
}

pub fn plan_smart_export(state: &TimelineState, start: f64, duration: f64) -> Vec<SmartSegment> {
    let end = start + duration;
    let visual: Vec<&TimelineClip> = state
        .clips
        .iter()
        .filter(|clip| {
            matches!(
                clip.kind,
                crate::model::ClipKind::Video
                    | crate::model::ClipKind::Image
                    | crate::model::ClipKind::Generated
                    | crate::model::ClipKind::Text
            )
        })
        .collect();
    if visual
        .iter()
        .any(|clip| clip.kind != crate::model::ClipKind::Video)
    {
        return vec![SmartSegment {
            start,
            end,
            mode: "render".to_string(),
            reason: "mixed layers".to_string(),
        }];
    }
    let mut segments = Vec::new();
    for clip in visual {
        let clip_start = clip.start.max(start);
        let clip_end = clip.end().min(end);
        if clip_end <= clip_start {
            continue;
        }
        if let Some(reason) = clip_needs_render(clip) {
            segments.push(SmartSegment {
                start: clip_start,
                end: clip_end,
                mode: "render".to_string(),
                reason: reason.to_string(),
            });
        } else {
            let edge = (clip_end - clip_start).min(1.0);
            if edge > 0.0 && clip_end - clip_start > edge * 2.0 {
                segments.push(SmartSegment {
                    start: clip_start,
                    end: clip_start + edge,
                    mode: "render".to_string(),
                    reason: "partial GOP at cut".to_string(),
                });
                segments.push(SmartSegment {
                    start: clip_start + edge,
                    end: clip_end - edge,
                    mode: "copy".to_string(),
                    reason: "unchanged GOP".to_string(),
                });
                segments.push(SmartSegment {
                    start: clip_end - edge,
                    end: clip_end,
                    mode: "render".to_string(),
                    reason: "partial GOP at cut".to_string(),
                });
            } else {
                segments.push(SmartSegment {
                    start: clip_start,
                    end: clip_end,
                    mode: "render".to_string(),
                    reason: "short clip".to_string(),
                });
            }
        }
    }
    segments
}
