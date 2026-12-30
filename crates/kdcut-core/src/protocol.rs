use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::model::{
    clip_at_time, seek_limit, timeline_duration, ProjectSnapshot, TimelineClip, TimelineMarker,
    TimelineState, Track,
};
use crate::ops::{
    add_clip, add_marker, delete_clips, delete_marker, move_clips, paste_clips, replace_clips,
    set_clip_fade, set_clip_label_color, set_playhead, split_clip, trim_clip, update_clip,
    update_marker, ClipPatch,
};
use crate::ops_ext::{
    add_track, any_locked, append_clip, clear_in_out, clip_locked, close_gap, detach_audio,
    insert_clip, link_clips, normalize_frames, overwrite_clip, paste_attributes, remove_track,
    reorder_tracks, reset_clip_transform, restore_audio, reverse_clip, ripple_delete, ripple_trim,
    roll_trim, set_clip_transform, set_frame_rate, set_in_out, slide_clip, slip_clip, unlink_clips,
    update_track,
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
    if let Some(v) = value.get("scale").and_then(Value::as_f64) {
        patch.scale = Some(v);
    }
    if let Some(v) = value.get("rotation").and_then(Value::as_f64) {
        patch.rotation = Some(v);
    }
    if let Some(v) = value.get("fit").and_then(Value::as_str) {
        patch.fit = Some(v.to_string());
    }
    if let Some(crop) = value.get("crop") {
        if let Ok(parsed) = serde_json::from_value::<crate::model::ClipCrop>(crop.clone()) {
            patch.crop = Some(parsed);
        }
    }
    if let Some(v) = value.get("reversed").and_then(Value::as_bool) {
        patch.reversed = Some(v);
    }
    if let Some(v) = value.get("speed").and_then(Value::as_f64) {
        patch.speed = Some(v);
    }
    if let Some(v) = value.get("preservePitch").and_then(Value::as_bool) {
        patch.preserve_pitch = Some(v);
    }
    if let Some(eq) = value.get("eq") {
        patch.eq = Some(eq.clone());
    }
    if let Some(compressor) = value.get("compressor") {
        patch.compressor = Some(compressor.clone());
    }
    if let Some(v) = value.get("muteEmbeddedAudio").and_then(Value::as_bool) {
        patch.mute_embedded_audio = Some(v);
    }
    if let Some(link) = value.get("linkGroupId") {
        patch.link_group_id = Some(link.as_str().map(ToOwned::to_owned));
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
    if let Some(keys) = value.get("keyframes") {
        patch.keyframes = Some(if keys.is_null() {
            None
        } else {
            Some(keys.clone())
        });
    }
    if let Some(v) = value.get("denoiseLuma").and_then(Value::as_f64) {
        patch.denoise_luma = Some(v);
    }
    if let Some(v) = value.get("denoiseChroma").and_then(Value::as_f64) {
        patch.denoise_chroma = Some(v);
    }
    if let Some(voice) = value.get("voice") {
        patch.voice = Some(voice.clone());
    }
    if let Some(v) = value.get("audioDenoise").and_then(Value::as_f64) {
        patch.audio_denoise = Some(v);
    }
    if let Some(v) = value.get("normalizeGain").and_then(Value::as_f64) {
        patch.normalize_gain = Some(v);
    }
    if let Some(v) = value.get("enhanceScale").and_then(Value::as_f64) {
        patch.enhance_scale = Some(v);
    }
    if let Some(v) = value.get("slowMoMode").and_then(Value::as_str) {
        patch.slow_mo_mode = Some(v.to_string());
    }
    if let Some(stabilize) = value.get("stabilize") {
        patch.stabilize = Some(stabilize.clone());
    }
    if let Some(cache) = value.get("stabilizeCache") {
        patch.stabilize_cache = Some(cache.as_str().map(ToOwned::to_owned));
    }
    if let Some(group) = value.get("multicamGroupId") {
        patch.multicam_group_id = Some(group.as_str().map(ToOwned::to_owned));
    }
    if let Some(v) = value.get("multicamAngle").and_then(Value::as_f64) {
        patch.multicam_angle = Some(v);
    }
    patch
}

fn clips_adjacent(left: &crate::model::TimelineClip, right: &crate::model::TimelineClip) -> bool {
    left.track_id == right.track_id && (left.end() - right.start).abs() <= 1e-3
}

fn clamp_transition_duration(
    left: &crate::model::TimelineClip,
    right: &crate::model::TimelineClip,
    duration: f64,
) -> f64 {
    let max = left.duration.min(right.duration).clamp(0.0, 4.0);
    if max < 0.05 {
        return 0.0;
    }
    let value = if duration.is_finite() { duration } else { 0.5 };
    value.clamp(0.05, max)
}

fn prune_transitions(state: &mut TimelineState) {
    let clips = state.clips.clone();
    state.transitions.retain(|transition| {
        let Some(left) = clips.iter().find(|clip| clip.id == transition.left_clip_id) else {
            return false;
        };
        let Some(right) = clips
            .iter()
            .find(|clip| clip.id == transition.right_clip_id)
        else {
            return false;
        };
        clips_adjacent(left, right)
            && clamp_transition_duration(left, right, transition.duration) > 0.0
    });
    for transition in &mut state.transitions {
        if let (Some(left), Some(right)) = (
            clips.iter().find(|clip| clip.id == transition.left_clip_id),
            clips
                .iter()
                .find(|clip| clip.id == transition.right_clip_id),
        ) {
            transition.track_id = left.track_id.clone();
            transition.duration = clamp_transition_duration(left, right, transition.duration);
        }
    }
}

fn add_transition(
    state: &TimelineState,
    mut transition: crate::model::TimelineTransition,
) -> Result<TimelineState, String> {
    let left = state
        .clips
        .iter()
        .find(|clip| clip.id == transition.left_clip_id)
        .ok_or_else(|| "Transitions need two adjacent clips on the same track".to_string())?;
    let right = state
        .clips
        .iter()
        .find(|clip| clip.id == transition.right_clip_id)
        .ok_or_else(|| "Transitions need two adjacent clips on the same track".to_string())?;
    if !clips_adjacent(left, right) {
        return Err("Transitions need two adjacent clips on the same track".into());
    }
    let duration = clamp_transition_duration(left, right, transition.duration);
    if duration <= 0.0 {
        return Err("Not enough clip length for a transition".into());
    }
    transition.track_id = left.track_id.clone();
    transition.duration = duration;
    if !matches!(
        transition.kind.as_str(),
        "crossfade" | "dip" | "wipe" | "slide"
    ) {
        transition.kind = "crossfade".into();
    }
    let mut next = state.clone();
    next.transitions.retain(|item| {
        item.left_clip_id != transition.left_clip_id
            || item.right_clip_id != transition.right_clip_id
    });
    next.transitions.push(transition);
    Ok(next)
}

fn update_transition(
    state: &TimelineState,
    id: &str,
    patch: &Value,
) -> Result<TimelineState, String> {
    let current = state
        .transitions
        .iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "Transition not found".to_string())?;
    let left = state
        .clips
        .iter()
        .find(|clip| clip.id == current.left_clip_id)
        .ok_or_else(|| "Transition clips are missing".to_string())?;
    let right = state
        .clips
        .iter()
        .find(|clip| clip.id == current.right_clip_id)
        .ok_or_else(|| "Transition clips are missing".to_string())?;
    let mut next = state.clone();
    if let Some(item) = next.transitions.iter_mut().find(|item| item.id == id) {
        if let Some(kind) = patch.get("type").and_then(Value::as_str) {
            if matches!(kind, "crossfade" | "dip" | "wipe" | "slide") {
                item.kind = kind.to_string();
            }
        }
        if let Some(duration) = patch.get("duration").and_then(Value::as_f64) {
            item.duration = clamp_transition_duration(left, right, duration);
        }
    }
    Ok(next)
}

fn inverse_replace(state: &TimelineState) -> Value {
    let mut value = json!({
        "v": PROTOCOL_VERSION,
        "type": "ReplaceTimeline",
        "clips": state.clips,
        "markers": state.markers,
        "transitions": state.transitions,
        "playhead": state.playhead,
        "tracks": state.tracks,
    });
    if let Some(frame_rate) = state.frame_rate {
        value["frameRate"] = json!(frame_rate);
    }
    if let Some(in_point) = state.in_point {
        value["inPoint"] = json!(in_point);
    }
    if let Some(out_point) = state.out_point {
        value["outPoint"] = json!(out_point);
    }
    value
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
        Ok((mut next, inverse, message)) => {
            prune_transitions(&mut next);
            json!({
                "ok": true,
                "v": PROTOCOL_VERSION,
                "timeline": next,
                "inverse": inverse,
                "message": message,
            })
            .to_string()
        }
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
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let (next, message) =
                split_clip(state, &clip_id, playhead, &new_clip_id).map_err(|err| err.message)?;
            Ok((next, inverse, Some(message)))
        }
        "TrimClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let edge = string_field(payload, "edge")?;
            let time = number_field(payload, "time")?;
            let source = optional_number(payload, "sourceDuration");
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let next =
                trim_clip(state, &clip_id, &edge, time, source).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "MoveClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let start = number_field(payload, "start")?;
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let mut next = move_clips(state, &[(clip_id.clone(), start.max(0.0))]);
            if let Some(track_id) = payload.get("trackId").and_then(Value::as_str) {
                if state
                    .tracks
                    .iter()
                    .any(|track| track.id == track_id && track.locked.unwrap_or(false))
                {
                    return Err("Track is locked".into());
                }
                if let Some(clip) = next.clips.iter_mut().find(|clip| clip.id == clip_id) {
                    clip.track_id = track_id.to_string();
                }
            }
            Ok((next, inverse, None))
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
            let ids: Vec<String> = parsed.iter().map(|(id, _)| id.clone()).collect();
            if any_locked(state, &ids) {
                return Err("Track is locked".into());
            }
            let mut next = move_clips(state, &parsed);
            if let Some(updates) = payload.get("updates").and_then(Value::as_array) {
                for item in updates {
                    if let (Some(id), Some(track_id)) = (
                        item.get("id").and_then(Value::as_str),
                        item.get("trackId").and_then(Value::as_str),
                    ) {
                        if let Some(clip) = next.clips.iter_mut().find(|clip| clip.id == id) {
                            clip.track_id = track_id.to_string();
                        }
                    }
                }
            }
            Ok((next, inverse, None))
        }
        "DeleteClips" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            if any_locked(state, &ids) {
                return Err("Track is locked".into());
            }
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
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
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
            if let Some(tracks) = payload.get("tracks") {
                next.tracks = serde_json::from_value(tracks.clone())
                    .map_err(|err| format!("Invalid tracks: {err}"))?;
            }
            if let Some(frame_rate) = payload.get("frameRate").and_then(Value::as_f64) {
                next.frame_rate = Some(frame_rate);
            }
            if payload.get("inPoint").is_some() {
                next.in_point = payload.get("inPoint").and_then(Value::as_f64);
            }
            if payload.get("outPoint").is_some() {
                next.out_point = payload.get("outPoint").and_then(Value::as_f64);
            }
            if let Some(transitions) = payload.get("transitions") {
                next.transitions = serde_json::from_value(transitions.clone())
                    .map_err(|err| format!("Invalid transitions: {err}"))?;
            }
            if let Some(sequences) = payload.get("sequences") {
                next.sequences = serde_json::from_value(sequences.clone())
                    .map_err(|err| format!("Invalid sequences: {err}"))?;
            }
            Ok((next, inverse, None))
        }
        "AddTrack" => {
            let track: Track = serde_json::from_value(
                payload
                    .get("track")
                    .cloned()
                    .ok_or_else(|| "Missing track".to_string())?,
            )
            .map_err(|err| format!("Invalid track: {err}"))?;
            let name = track.name.clone();
            let next = add_track(state, track).map_err(|err| err.message)?;
            Ok((next, inverse, Some(format!("Added {name}"))))
        }
        "RemoveTrack" => {
            let track_id = string_field(payload, "trackId")?;
            let name = state
                .tracks
                .iter()
                .find(|track| track.id == track_id)
                .map(|track| track.name.clone())
                .unwrap_or_else(|| "track".into());
            let next = remove_track(state, &track_id).map_err(|err| err.message)?;
            Ok((next, inverse, Some(format!("Removed {name}"))))
        }
        "ReorderTracks" => {
            let track_ids: Vec<String> = serde_json::from_value(
                payload
                    .get("trackIds")
                    .cloned()
                    .ok_or_else(|| "Missing trackIds".to_string())?,
            )
            .map_err(|err| format!("Invalid trackIds: {err}"))?;
            let next = reorder_tracks(state, &track_ids).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Reordered tracks".into())))
        }
        "UpdateTrack" => {
            let track_id = string_field(payload, "trackId")?;
            let patch = payload.get("patch").cloned().unwrap_or(Value::Null);
            let next = update_track(state, &track_id, &patch).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "RippleDelete" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            let next = ripple_delete(state, &ids).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Ripple deleted clips".into())))
        }
        "RippleTrim" => {
            let clip_id = string_field(payload, "clipId")?;
            let edge = string_field(payload, "edge")?;
            let time = number_field(payload, "time")?;
            let source = optional_number(payload, "sourceDuration");
            let next =
                ripple_trim(state, &clip_id, &edge, time, source).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "CloseGap" => {
            let track_id = string_field(payload, "trackId")?;
            let time = number_field(payload, "time")?;
            let next = close_gap(state, &track_id, time).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Closed gap".into())))
        }
        "SetClipTransform" => {
            let clip_id = string_field(payload, "clipId")?;
            let patch = payload.get("patch").cloned().unwrap_or(Value::Null);
            let next = set_clip_transform(state, &clip_id, &patch).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "ResetClipTransform" => {
            let clip_id = string_field(payload, "clipId")?;
            let next = reset_clip_transform(state, &clip_id).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Reset transform".into())))
        }
        "ReverseClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let reversed = payload
                .get("reversed")
                .and_then(Value::as_bool)
                .ok_or_else(|| "Missing reversed".to_string())?;
            let next = reverse_clip(state, &clip_id, reversed).map_err(|err| err.message)?;
            Ok((
                next,
                inverse,
                Some(if reversed {
                    "Reversed clip".into()
                } else {
                    "Restored forward playback".into()
                }),
            ))
        }
        "DetachAudio" => {
            let clip_id = string_field(payload, "clipId")?;
            let audio_clip = parse_clip(
                payload
                    .get("audioClip")
                    .ok_or_else(|| "Missing audioClip".to_string())?,
            )?;
            let link = payload
                .get("linkGroupId")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            let next =
                detach_audio(state, &clip_id, audio_clip, link).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Detached audio".into())))
        }
        "RestoreAudio" => {
            let clip_id = string_field(payload, "clipId")?;
            let next = restore_audio(state, &clip_id).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Restored audio".into())))
        }
        "LinkClips" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            let link = string_field(payload, "linkGroupId")?;
            let next = link_clips(state, &ids, &link).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Linked clips".into())))
        }
        "UnlinkClips" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            let next = unlink_clips(state, &ids).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Unlinked clips".into())))
        }
        "InsertClip" => {
            let clip = parse_clip(
                payload
                    .get("clip")
                    .ok_or_else(|| "Missing clip".to_string())?,
            )?;
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("newClipIds")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )
            .unwrap_or_default();
            let next = insert_clip(state, clip, &ids).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Inserted clip".into())))
        }
        "OverwriteClip" => {
            let clip = parse_clip(
                payload
                    .get("clip")
                    .ok_or_else(|| "Missing clip".to_string())?,
            )?;
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("newClipIds")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )
            .unwrap_or_default();
            let next = overwrite_clip(state, clip, &ids).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Overwrote timeline".into())))
        }
        "AppendClip" => {
            let clip = parse_clip(
                payload
                    .get("clip")
                    .ok_or_else(|| "Missing clip".to_string())?,
            )?;
            let next = append_clip(state, clip).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Appended clip".into())))
        }
        "SlipClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let delta = number_field(payload, "delta")?;
            let source = optional_number(payload, "sourceDuration");
            let next = slip_clip(state, &clip_id, delta, source).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "SlideClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let start = number_field(payload, "start")?;
            let sources = payload
                .get("sourceDurations")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let next = slide_clip(state, &clip_id, start, &sources).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "RollTrim" => {
            let left = string_field(payload, "leftClipId")?;
            let right = string_field(payload, "rightClipId")?;
            let time = number_field(payload, "time")?;
            let sources = payload
                .get("sourceDurations")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let next =
                roll_trim(state, &left, &right, time, &sources).map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "PasteAttributes" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            let attributes = payload.get("attributes").cloned().unwrap_or(Value::Null);
            let next = paste_attributes(state, &ids, &attributes).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Pasted clip attributes".into())))
        }
        "SetFrameRate" => {
            let frame_rate = number_field(payload, "frameRate")?;
            let next = set_frame_rate(state, frame_rate);
            let fps = next.frame_rate.unwrap_or(30.0);
            Ok((next, inverse, Some(format!("Set frame rate to {fps} fps"))))
        }
        "SetInOut" => {
            let inn = optional_number(payload, "inPoint");
            let out = optional_number(payload, "outPoint");
            let next = set_in_out(state, inn, out).map_err(|err| err.message)?;
            Ok((next, inverse, Some("Updated in and out points".into())))
        }
        "ClearInOut" => {
            let next = clear_in_out(state);
            Ok((next, inverse, Some("Cleared in and out points".into())))
        }
        "NormalizeFrames" => Ok((normalize_frames(state), inverse, None)),
        "SetClipKeyframes" => {
            let clip_id = string_field(payload, "clipId")?;
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let mut next = state.clone();
            if let Some(clip) = next.clips.iter_mut().find(|item| item.id == clip_id) {
                clip.keyframes = payload.get("keyframes").and_then(|value| {
                    if value.is_null() {
                        None
                    } else {
                        crate::keyframes::sanitize_keyframes(value, clip.duration)
                    }
                });
            }
            Ok((next, inverse, Some("Updated keyframes".into())))
        }
        "AddTransition" => {
            let transition: crate::model::TimelineTransition = serde_json::from_value(
                payload
                    .get("transition")
                    .cloned()
                    .ok_or_else(|| "Missing transition".to_string())?,
            )
            .map_err(|err| format!("Invalid transition: {err}"))?;
            let next = add_transition(state, transition)?;
            Ok((next, inverse, Some("Added transition".into())))
        }
        "UpdateTransition" => {
            let id = string_field(payload, "id")?;
            let patch = payload.get("patch").cloned().unwrap_or(json!({}));
            let next = update_transition(state, &id, &patch)?;
            Ok((next, inverse, None))
        }
        "DeleteTransition" => {
            let id = string_field(payload, "id")?;
            let mut next = state.clone();
            next.transitions.retain(|item| item.id != id);
            Ok((next, inverse, Some("Removed transition".into())))
        }
        "SetClipSpeedCurve" => {
            let clip_id = string_field(payload, "clipId")?;
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let mut next = state.clone();
            if let Some(clip) = next.clips.iter_mut().find(|item| item.id == clip_id) {
                let span = (clip.trim_out - clip.trim_in).max(crate::time::MIN_CLIP_DURATION);
                let curve =
                    crate::speed_ramp::sanitize_speed_curve(payload.get("speedCurve"), span);
                clip.speed_curve = curve
                    .as_ref()
                    .map(|points| crate::speed_ramp::curve_to_value(points));
                clip.duration = crate::speed_ramp::timeline_duration_for_clip(clip)
                    .max(crate::time::MIN_CLIP_DURATION);
            }
            let message = if payload
                .get("speedCurve")
                .is_some_and(|value| !value.is_null())
            {
                "Updated speed ramp"
            } else {
                "Cleared speed ramp"
            };
            Ok((next, inverse, Some(message.into())))
        }
        "NumericTrim" => {
            let clip_id = string_field(payload, "clipId")?;
            let tool = string_field(payload, "tool")?;
            let frames = number_field(payload, "frames")?;
            let fps = state.frame_rate.unwrap_or(30.0).max(1.0);
            let delta = frames / fps;
            let clip = state
                .clips
                .iter()
                .find(|item| item.id == clip_id)
                .ok_or_else(|| "Clip not found".to_string())?
                .clone();
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            if tool == "slip" {
                let source = optional_number(payload, "sourceDuration");
                let next = slip_clip(state, &clip_id, delta, source).map_err(|err| err.message)?;
                let applied = next
                    .clips
                    .iter()
                    .find(|item| item.id == clip_id)
                    .map(|item| item.trim_in - clip.trim_in)
                    .unwrap_or(0.0);
                let message = if (applied - delta).abs() > 1e-6 {
                    Some("Trim stopped at the start or end of the source media".into())
                } else {
                    None
                };
                return Ok((next, inverse, message));
            }
            if tool == "slide" {
                let sources = payload
                    .get("sourceDurations")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                let next = slide_clip(state, &clip_id, clip.start + delta, &sources)
                    .map_err(|err| err.message)?;
                return Ok((next, inverse, None));
            }
            if tool == "roll" {
                let right = state
                    .clips
                    .iter()
                    .filter(|item| {
                        item.track_id == clip.track_id
                            && item.id != clip.id
                            && item.start + 1e-4 >= clip.start + clip.duration
                    })
                    .min_by(|a, b| {
                        a.start
                            .partial_cmp(&b.start)
                            .unwrap_or(std::cmp::Ordering::Equal)
                    })
                    .ok_or_else(|| "Roll needs an adjacent clip".to_string())?;
                let sources = payload
                    .get("sourceDurations")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                let next = roll_trim(
                    state,
                    &clip.id,
                    &right.id,
                    clip.start + clip.duration + delta,
                    &sources,
                )
                .map_err(|err| err.message)?;
                return Ok((next, inverse, None));
            }
            let source = optional_number(payload, "sourceDuration");
            let next = ripple_trim(
                state,
                &clip_id,
                "end",
                clip.start + clip.duration + delta,
                source,
            )
            .map_err(|err| err.message)?;
            Ok((next, inverse, None))
        }
        "SplitClipAtTimes" => {
            let clip_id = string_field(payload, "clipId")?;
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let origin = state
                .clips
                .iter()
                .find(|item| item.id == clip_id)
                .ok_or_else(|| "Clip not found".to_string())?
                .clone();
            let mut times: Vec<f64> =
                serde_json::from_value(payload.get("times").cloned().unwrap_or_else(|| json!([])))
                    .unwrap_or_default();
            times.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
            let new_ids: Vec<String> = serde_json::from_value(
                payload
                    .get("newClipIds")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )
            .unwrap_or_default();
            let mut next = state.clone();
            for (i, time) in times.iter().enumerate() {
                let target = next.clips.iter().find(|item| {
                    item.track_id == origin.track_id
                        && *time > item.start + 1e-6
                        && *time < item.start + item.duration - 1e-6
                });
                let Some(target) = target.cloned() else {
                    continue;
                };
                let new_id = new_ids
                    .get(times.len() - 1 - i)
                    .cloned()
                    .unwrap_or_else(|| format!("{clip_id}_s{i}"));
                if let Ok((split, _)) = split_clip(&next, &target.id, *time, &new_id) {
                    next = split;
                }
            }
            Ok((next, inverse, Some("Split clip at detected cuts".into())))
        }
        "CreateCompoundClip" => {
            let ids: Vec<String> = serde_json::from_value(
                payload
                    .get("ids")
                    .cloned()
                    .ok_or_else(|| "Missing ids".to_string())?,
            )
            .map_err(|err| format!("Invalid ids: {err}"))?;
            if any_locked(state, &ids) {
                return Err("Track is locked".into());
            }
            let selected = state
                .clips
                .iter()
                .filter(|clip| ids.contains(&clip.id))
                .count();
            if selected < 2 {
                return Err("Select at least two clips to make a compound clip".into());
            }
            let sequence = payload
                .get("sequence")
                .cloned()
                .ok_or_else(|| "Missing sequence".to_string())?;
            let mut clip = parse_clip(
                payload
                    .get("clip")
                    .ok_or_else(|| "Missing clip".to_string())?,
            )?;
            clip.kind = crate::model::ClipKind::Compound;
            if let Some(clips) = sequence.get("clips").and_then(Value::as_array) {
                let duration = clips.iter().fold(0.1_f64, |max, item| {
                    let start = item.get("start").and_then(Value::as_f64).unwrap_or(0.0);
                    let dur = item.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
                    max.max(start + dur)
                });
                clip.duration = duration;
            }
            let mut next = state.clone();
            next.clips.retain(|item| !ids.contains(&item.id));
            next.clips.push(clip);
            let sequence_id = sequence
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            next.sequences.retain(|item| {
                item.get("id").and_then(Value::as_str) != Some(sequence_id.as_str())
            });
            next.sequences.push(sequence);
            Ok((next, inverse, Some("Created compound clip".into())))
        }
        "DecomposeCompoundClip" => {
            let clip_id = string_field(payload, "clipId")?;
            let clip = state
                .clips
                .iter()
                .find(|item| item.id == clip_id)
                .ok_or_else(|| "Select a compound clip to decompose".to_string())?
                .clone();
            if clip.kind != crate::model::ClipKind::Compound || clip.compound_id.is_none() {
                return Err("Select a compound clip to decompose".into());
            }
            if clip_locked(state, &clip_id) {
                return Err("Track is locked".into());
            }
            let compound_id = clip.compound_id.clone().unwrap();
            let sequence = state
                .sequences
                .iter()
                .find(|item| item.get("id").and_then(Value::as_str) == Some(compound_id.as_str()))
                .cloned()
                .ok_or_else(|| "Compound clip contents are missing".to_string())?;
            let mut next = state.clone();
            next.clips.retain(|item| item.id != clip.id);
            if let Some(inners) = sequence.get("clips").and_then(Value::as_array) {
                for inner in inners {
                    let mut restored = parse_clip(inner)?;
                    restored.id = format!("{}_{}", clip.id, restored.id);
                    restored.start = clip.start + restored.start - clip.trim_in;
                    restored.track_id = clip.track_id.clone();
                    next.clips.push(restored);
                }
            }
            let used: Vec<String> = next
                .clips
                .iter()
                .filter_map(|item| item.compound_id.clone())
                .collect();
            next.sequences.retain(|item| {
                item.get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| used.iter().any(|item_id| item_id == id))
            });
            Ok((next, inverse, Some("Decomposed compound clip".into())))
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
