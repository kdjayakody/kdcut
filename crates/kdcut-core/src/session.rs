use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::model::{TimelineClip, TimelineMarker, TimelineState, Track};
use crate::protocol::{apply_command_json, query_json};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineChangeSet {
    pub revision: u64,
    pub added_clips: Vec<TimelineClip>,
    pub updated_clips: Vec<TimelineClip>,
    pub removed_clip_ids: Vec<String>,
    pub added_tracks: Vec<Track>,
    pub updated_tracks: Vec<Track>,
    pub removed_track_ids: Vec<String>,
    pub added_markers: Vec<TimelineMarker>,
    pub updated_markers: Vec<TimelineMarker>,
    pub removed_marker_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub playhead: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame_rate: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_point: Option<Option<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub out_point: Option<Option<f64>>,
}

#[derive(Clone, Debug)]
pub struct EngineSession {
    timeline: TimelineState,
    revision: u64,
    undo: Vec<TimelineState>,
}

impl EngineSession {
    pub fn load(state_json: &str) -> Result<Self, String> {
        let timeline: TimelineState =
            serde_json::from_str(state_json).map_err(|error| error.to_string())?;
        Ok(Self {
            timeline,
            revision: 0,
            undo: Vec::new(),
        })
    }

    pub fn snapshot_json(&self) -> String {
        serde_json::to_string(&self.timeline).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn apply(&mut self, command_json: &str) -> String {
        let state_json = self.snapshot_json();
        let raw = apply_command_json(&state_json, command_json);
        let parsed: Value = serde_json::from_str(&raw).unwrap_or_else(|_| json!({ "ok": false }));
        if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
            return json!({
                "ok": false,
                "revision": self.revision,
                "error": parsed.get("error").and_then(Value::as_str).unwrap_or("Command failed"),
                "transferredFullTimeline": false
            })
            .to_string();
        }
        let next: TimelineState = match serde_json::from_value(parsed["timeline"].clone()) {
            Ok(state) => state,
            Err(error) => {
                return json!({
                    "ok": false,
                    "revision": self.revision,
                    "error": error.to_string(),
                    "transferredFullTimeline": false
                })
                .to_string();
            }
        };
        let changes = diff_timeline(&self.timeline, &next, self.revision + 1);
        self.undo.push(self.timeline.clone());
        self.timeline = next;
        self.revision += 1;
        json!({
            "ok": true,
            "revision": self.revision,
            "changes": changes,
            "message": parsed.get("message").cloned().unwrap_or(Value::Null),
            "transferredFullTimeline": false
        })
        .to_string()
    }

    pub fn apply_batch(&mut self, commands_json: &str) -> String {
        let commands: Vec<Value> = match serde_json::from_str(commands_json) {
            Ok(value) => value,
            Err(error) => {
                return json!({
                    "ok": false,
                    "revision": self.revision,
                    "error": error.to_string(),
                    "transferredFullTimeline": false
                })
                .to_string();
            }
        };
        let start = self.timeline.clone();
        let start_revision = self.revision;
        let start_undo = self.undo.len();
        for command in commands {
            let result = self.apply(&command.to_string());
            let parsed: Value =
                serde_json::from_str(&result).unwrap_or_else(|_| json!({ "ok": false }));
            if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
                self.timeline = start;
                self.revision = start_revision;
                self.undo.truncate(start_undo);
                return json!({
                    "ok": false,
                    "revision": self.revision,
                    "error": parsed.get("error").cloned().unwrap_or(json!("Batch failed")),
                    "transferredFullTimeline": false
                })
                .to_string();
            }
        }
        json!({
            "ok": true,
            "revision": self.revision,
            "changes": diff_timeline(&start, &self.timeline, self.revision),
            "message": "Batch applied",
            "transferredFullTimeline": false
        })
        .to_string()
    }

    pub fn query(&self, query: &str) -> String {
        query_json(&self.snapshot_json(), query)
    }
}

pub fn diff_timeline(
    previous: &TimelineState,
    next: &TimelineState,
    revision: u64,
) -> TimelineChangeSet {
    TimelineChangeSet {
        revision,
        added_clips: next
            .clips
            .iter()
            .filter(|clip| !previous.clips.iter().any(|item| item.id == clip.id))
            .cloned()
            .collect(),
        updated_clips: next
            .clips
            .iter()
            .filter(|clip| {
                previous
                    .clips
                    .iter()
                    .any(|item| item.id == clip.id && item != *clip)
            })
            .cloned()
            .collect(),
        removed_clip_ids: previous
            .clips
            .iter()
            .filter(|clip| !next.clips.iter().any(|item| item.id == clip.id))
            .map(|clip| clip.id.clone())
            .collect(),
        added_tracks: next
            .tracks
            .iter()
            .filter(|track| !previous.tracks.iter().any(|item| item.id == track.id))
            .cloned()
            .collect(),
        updated_tracks: next
            .tracks
            .iter()
            .filter(|track| {
                previous
                    .tracks
                    .iter()
                    .any(|item| item.id == track.id && item != *track)
            })
            .cloned()
            .collect(),
        removed_track_ids: previous
            .tracks
            .iter()
            .filter(|track| !next.tracks.iter().any(|item| item.id == track.id))
            .map(|track| track.id.clone())
            .collect(),
        added_markers: next
            .markers
            .iter()
            .filter(|marker| !previous.markers.iter().any(|item| item.id == marker.id))
            .cloned()
            .collect(),
        updated_markers: next
            .markers
            .iter()
            .filter(|marker| {
                previous
                    .markers
                    .iter()
                    .any(|item| item.id == marker.id && item != *marker)
            })
            .cloned()
            .collect(),
        removed_marker_ids: previous
            .markers
            .iter()
            .filter(|marker| !next.markers.iter().any(|item| item.id == marker.id))
            .map(|marker| marker.id.clone())
            .collect(),
        playhead: (previous.playhead != next.playhead).then_some(next.playhead),
        frame_rate: (previous.frame_rate != next.frame_rate)
            .then_some(next.frame_rate)
            .flatten(),
        in_point: (previous.in_point != next.in_point).then_some(next.in_point),
        out_point: (previous.out_point != next.out_point).then_some(next.out_point),
    }
}

pub fn apply_change_set(state: &TimelineState, changes: &TimelineChangeSet) -> TimelineState {
    let mut next = state.clone();
    next.clips
        .retain(|clip| !changes.removed_clip_ids.iter().any(|id| id == &clip.id));
    for clip in changes
        .added_clips
        .iter()
        .chain(changes.updated_clips.iter())
    {
        if let Some(existing) = next.clips.iter_mut().find(|item| item.id == clip.id) {
            *existing = clip.clone();
        } else {
            next.clips.push(clip.clone());
        }
    }
    next.tracks
        .retain(|track| !changes.removed_track_ids.iter().any(|id| id == &track.id));
    for track in changes
        .added_tracks
        .iter()
        .chain(changes.updated_tracks.iter())
    {
        if let Some(existing) = next.tracks.iter_mut().find(|item| item.id == track.id) {
            *existing = track.clone();
        } else {
            next.tracks.push(track.clone());
        }
    }
    next.markers
        .retain(|marker| !changes.removed_marker_ids.iter().any(|id| id == &marker.id));
    for marker in changes
        .added_markers
        .iter()
        .chain(changes.updated_markers.iter())
    {
        if let Some(existing) = next.markers.iter_mut().find(|item| item.id == marker.id) {
            *existing = marker.clone();
        } else {
            next.markers.push(marker.clone());
        }
    }
    if let Some(playhead) = changes.playhead {
        next.playhead = playhead;
    }
    if let Some(frame_rate) = changes.frame_rate {
        next.frame_rate = Some(frame_rate);
    }
    if let Some(in_point) = changes.in_point {
        next.in_point = in_point;
    }
    if let Some(out_point) = changes.out_point {
        next.out_point = out_point;
    }
    next
}
