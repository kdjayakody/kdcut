use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::model::{
    clip_at_time, seek_limit, timeline_duration, ProjectSnapshot, TimelineClip, TimelineMarker,
    TimelineState,
};
use crate::ops::{
    add_clip, add_marker, delete_clips, delete_marker, move_clips, paste_clips, replace_clips,
    set_clip_fade, set_clip_label_color, set_playhead, split_clip, trim_clip, update_clip,
    update_marker, ClipPatch,
};

pub const PROTOCOL_VERSION: u32 = 1;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineCommand {
    pub v: u32,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(flatten)]
    pub payload: Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineQuery {
    pub v: u32,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(flatten)]
    pub payload: Value,
}

fn version_error(found: u32) -> String {
    json!({
        "ok": false,
        "v": PROTOCOL_VERSION,
        "error": format!(
            "Unsupported engine protocol version {found}; this engine speaks version {PROTOCOL_VERSION}."
        ),
    })
    .to_string()
}

fn fail(message: impl Into<String>) -> String {
    json!({
        "ok": false,
        "v": PROTOCOL_VERSION,
        "error": message.into(),
    })
    .to_string()
}

fn parse_state(json: &str) -> Result<TimelineState, String> {
    serde_json::from_str(json).map_err(|err| format!("Invalid timeline state: {err}"))
}

fn field<'a>(payload: &'a Value, name: &str) -> Option<&'a Value> {
    payload.get(name)
}

fn string_field(payload: &Value, name: &str) -> Result<String, String> {
    field(payload, name)
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .ok_or_else(|| format!("Missing string field '{name}'"))
}

fn number_field(payload: &Value, name: &str) -> Result<f64, String> {
    field(payload, name)
        .and_then(Value::as_f64)
        .ok_or_else(|| format!("Missing number field '{name}'"))
}

fn optional_number(payload: &Value, name: &str) -> Option<f64> {
    match field(payload, name) {
        Some(Value::Null) | None => None,
        Some(value) => value.as_f64(),
    }
}

fn parse_clip(value: &Value) -> Result<TimelineClip, String> {
    serde_json::from_value(value.clone()).map_err(|err| format!("Invalid clip: {err}"))
}

fn parse_clips(value: &Value) -> Result<Vec<TimelineClip>, String> {
    serde_json::from_value(value.clone()).map_err(|err| format!("Invalid clips: {err}"))
}

fn patch_from_value(value: &Value) -> ClipPatch {
    let mut patch = ClipPatch::default();
    if let Some(v) = value.get("start").and_then(Value::as_f64) {
        patch.start = Some(v);
    } else if value.get("start").is_some_and(Value::is_null) {
        patch.start = Some(f64::NAN);
    }
    if let Some(v) = value.get("duration").and_then(Value::as_f64) {
        patch.duration = Some(v);
    }
    if let Some(v) = value.get("trimIn").and_then(Value::as_f64) {
        patch.trim_in = Some(v);
    }
    if let Some(v) = value.get("trimOut").and_then(Value::as_f64) {
        patch.trim_out = Some(v);
    }
    if let Some(v) = value.get("volume").and_then(Value::as_f64) {
        patch.volume = Some(v);
    }
    if let Some(channels) = value.get("channels") {
        patch.channels = Some(channels.as_str().map(ToOwned::to_owned));
    }
    if let Some(v) = value.get("opacity").and_then(Value::as_f64) {
        patch.opacity = Some(v);
    }
    if let Some(v) = value.get("fadeIn").and_then(Value::as_f64) {
        patch.fade_in = Some(v);
    }
    if let Some(v) = value.get("fadeOut").and_then(Value::as_f64) {
        patch.fade_out = Some(v);
    }
    if let Some(v) = value.get("fontSize").and_then(Value::as_f64) {
        patch.font_size = Some(v);
    }
    if let Some(v) = value.get("x").and_then(Value::as_f64) {
        patch.x = Some(v);
    }
    if let Some(v) = value.get("y").and_then(Value::as_f64) {
        patch.y = Some(v);
    }
    if let Some(v) = value.get("text").and_then(Value::as_str) {
        patch.text = Some(v.to_string());
    }
    if let Some(v) = value.get("color").and_then(Value::as_str) {
        patch.color = Some(v.to_string());
    }
    if let Some(v) = value.get("name").and_then(Value::as_str) {
        patch.name = Some(v.to_string());
    }
    if let Some(label) = value.get("labelColor") {
        patch.label_color = Some(label.as_str().map(ToOwned::to_owned));
    }
    patch
}

fn inverse_replace(state: &TimelineState) -> Value {
    json!({
        "v": PROTOCOL_VERSION,
        "type": "ReplaceTimeline",
        "clips": state.clips,
        "markers": state.markers,
        "playhead": state.playhead,
    })
}

pub fn apply_command_json(state_json: &str, command_json: &str) -> String {
    let command: EngineCommand = match serde_json::from_str(command_json) {
        Ok(command) => command,
        Err(err) => return fail(format!("Invalid command: {err}")),
    };
    if command.v != PROTOCOL_VERSION {
        return version_error(command.v);
    }
    let state = match parse_state(state_json) {
        Ok(state) => state,
        Err(err) => return fail(err),
    };
    match apply_command(&state, &command) {
        Ok((next, inverse, message)) => json!({
            "ok": true,
            "v": PROTOCOL_VERSION,
            "timeline": next,
            "inverse": inverse,
            "message": message,
        })
        .to_string(),
        Err(err) => fail(err),
    }
}

fn apply_command(
    state: &TimelineState,
    command: &EngineCommand,
) -> Result<(TimelineState, Value, Option<String>), String> {
    let payload = &command.payload;
    let inverse = inverse_replace(state);
    match command.kind.as_str() {
        "SplitClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let playhead = number_field(payload, "playhead")?;
            let new_clip_id = string_field(payload, "newClipId")?;
            let (next, message) =
                split_clip(state, &clip_id, playhead, &new_clip_id).map_err(|err| err.message)?;
            Ok((next, inverse, Some(message)))
        }
        "TrimClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let edge = string_field(payload, "edge")?;
            let time = number_field(payload, "time")?;
            let source = optional_number(payload, "sourceDuration");
            let next =
                trim_clip(state, &clip_id, &edge, time, source).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "MoveClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let start = number_field(payload, "start")?;
            Ok((
                move_clips(state, &[(clip_id, start.max(0.0))]),
                inverse,
                None,
            ))
        }
        "MoveClips" => {
            let updates = payload
                .get("updates")
                .and_then(Value::as_array)
                .ok_or_else(|| "Missing updates".to_string())?;
            let mut parsed = Vec::new();
            for item in updates {
                let id = item
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "Move update missing id".to_string())?;
                let start = item
                    .get("start")
                    .and_then(Value::as_f64)
                    .ok_or_else(|| "Move update missing start".to_string())?;
                parsed.push((id.to_string(), crate::time::snap_time(start.max(0.0), 0.01)));
            }
            Ok((move_clips(state, &parsed), inverse, None))
        }
        "DeleteClips" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            Ok((delete_clips(state, &ids), inverse, None))
        }
        "AddClip" => {
            let clip = parse_clip(
                payload
                    .get("clip")
                    .ok_or_else(|| "Missing clip".to_string())?,
            )?;
            Ok((add_clip(state, clip), inverse, None))
        }
        "UpdateClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let patch = patch_from_value(payload.get("patch").unwrap_or(&Value::Null));
            let source = optional_number(payload, "sourceDuration");
            Ok((update_clip(state, &clip_id, &patch, source), inverse, None))
        }
        "SetClipFade" => {
            let clip_id = string_field(payload, "clipId")?;
            let edge = string_field(payload, "edge")?;
            let seconds = number_field(payload, "seconds")?;
            Ok((
                set_clip_fade(state, &clip_id, &edge, seconds),
                inverse,
                None,
            ))
        }
        "SetClipLabelColor" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            let color = payload.get("color").and_then(|value| {
                if value.is_null() {
                    None
                } else {
                    value.as_str().map(ToOwned::to_owned)
                }
            });
            Ok((set_clip_label_color(state, &ids, color), inverse, None))
        }
        "AddMarker" => {
            let marker: TimelineMarker = serde_json::from_value(
                payload
                    .get("marker")
                    .cloned()
                    .ok_or_else(|| "Missing marker".to_string())?,
            )
            .map_err(|err| format!("Invalid marker: {err}"))?;
            Ok((add_marker(state, marker), inverse, None))
        }
        "UpdateMarker" => {
            let id = string_field(payload, "id")?;
            let patch = payload.get("patch").cloned().unwrap_or(Value::Null);
            let time = patch.get("time").and_then(Value::as_f64);
            let label = patch
                .get("label")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            let color = patch
                .get("color")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            Ok((update_marker(state, &id, time, label, color), inverse, None))
        }
        "DeleteMarker" => {
            let id = string_field(payload, "id")?;
            Ok((delete_marker(state, &id), inverse, None))
        }
        "SetPlayhead" => {
            let time = number_field(payload, "time")?;
            Ok((set_playhead(state, time), inverse, None))
        }
        "PasteClips" | "DuplicateClips" => {
            let clips = parse_clips(
                payload
                    .get("clips")
                    .ok_or_else(|| "Missing clips".to_string())?,
            )?;
            Ok((paste_clips(state, clips), inverse, None))
        }
        "ReplaceTimeline" => {
            let clips = parse_clips(
                payload
                    .get("clips")
                    .ok_or_else(|| "Missing clips".to_string())?,
            )?;
            let mut next = replace_clips(state, clips);
            if let Some(markers) = payload.get("markers") {
                next.markers = serde_json::from_value(markers.clone())
                    .map_err(|err| format!("Invalid markers: {err}"))?;
            }
            if let Some(playhead) = payload.get("playhead").and_then(Value::as_f64) {
                next.playhead = playhead;
            }
            Ok((next, inverse, None))
        }
        other => Err(format!("Unknown command '{other}'")),
    }
}

pub fn query_json(state_json: &str, query_json: &str) -> String {
    let query: EngineQuery = match serde_json::from_str(query_json) {
        Ok(query) => query,
        Err(err) => return fail(format!("Invalid query: {err}")),
    };
    if query.v != PROTOCOL_VERSION {
        return version_error(query.v);
    }
    let state = match parse_state(state_json) {
        Ok(state) => state,
        Err(err) => return fail(err),
    };
    match query.kind.as_str() {
        "TimelineSnapshot" => json!({
            "ok": true,
            "v": PROTOCOL_VERSION,
            "timeline": state,
        })
        .to_string(),
        "Duration" => json!({
            "ok": true,
            "v": PROTOCOL_VERSION,
            "duration": timeline_duration(&state.clips),
            "seekLimit": seek_limit(&state.clips, &state.markers),
        })
        .to_string(),
        "ClipAtTime" => {
            let time = match number_field(&query.payload, "time") {
                Ok(time) => time,
                Err(err) => return fail(err),
            };
            let track_id = query.payload.get("trackId").and_then(Value::as_str);
            json!({
                "ok": true,
                "v": PROTOCOL_VERSION,
                "clip": clip_at_time(&state.clips, time, track_id),
            })
            .to_string()
        }
        other => fail(format!("Unknown query '{other}'")),
    }
}

pub fn parse_snapshot_json(raw: &str) -> String {
    match serde_json::from_str::<Value>(raw) {
        Ok(value) => {
            if value.get("version").and_then(Value::as_u64) != Some(1) {
                return fail("Project snapshot version must be 1.");
            }
            match serde_json::from_value::<ProjectSnapshot>(value) {
                Ok(snapshot) => json!({
                    "ok": true,
                    "v": PROTOCOL_VERSION,
                    "snapshot": snapshot,
                })
                .to_string(),
                Err(err) => fail(format!("Invalid project snapshot: {err}")),
            }
        }
        Err(_) => fail("Project snapshot is not valid JSON."),
    }
}
