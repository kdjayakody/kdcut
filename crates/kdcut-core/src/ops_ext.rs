use serde_json::Value;

use crate::fade::{clamp_fades, supports_visual_fade};
use crate::model::{ClipCrop, ClipKind, TimelineClip, TimelineState, Track, TrackKind};
use crate::ops::OpError;
use crate::time::{clamp, MIN_CLIP_DURATION};

const FRAME_RATES: [f64; 8] = [23.976, 24.0, 25.0, 29.97, 30.0, 50.0, 59.94, 60.0];

pub fn snap_to_frame(seconds: f64, fps: f64) -> f64 {
    if !seconds.is_finite() {
        return 0.0;
    }
    let rate = if fps > 0.0 { fps } else { 30.0 };
    (seconds * rate).round() / rate
}

pub fn normalize_frame_rate(value: f64) -> f64 {
    if !value.is_finite() || value <= 0.0 {
        return 30.0;
    }
    FRAME_RATES
        .iter()
        .copied()
        .find(|rate| (rate - value).abs() < 1e-6)
        .unwrap_or(30.0)
}

fn min_duration(state: &TimelineState) -> f64 {
    match state.frame_rate {
        Some(fps) if fps > 0.0 => MIN_CLIP_DURATION.max(1.0 / fps),
        _ => MIN_CLIP_DURATION,
    }
}

fn maybe_snap(state: &TimelineState, time: f64) -> f64 {
    match state.frame_rate {
        Some(fps) => snap_to_frame(time, fps),
        None => time,
    }
}

fn clip_end(clip: &TimelineClip) -> f64 {
    clip.start + clip.duration
}

fn track_locked(state: &TimelineState, track_id: &str) -> bool {
    state
        .tracks
        .iter()
        .any(|track| track.id == track_id && track.locked.unwrap_or(false))
}

fn source_duration(clip: &TimelineClip, source: Option<f64>) -> f64 {
    if clip.unbounded_source() {
        f64::INFINITY
    } else {
        source.unwrap_or(clip.trim_out)
    }
}

fn compatible(clip: &TimelineClip, track: &Track) -> bool {
    match clip.kind {
        ClipKind::Audio => track.kind == TrackKind::Audio,
        ClipKind::Text => track.kind == TrackKind::Text,
        _ => track.kind == TrackKind::Video,
    }
}

fn shift_after(
    clips: &mut [TimelineClip],
    track_id: &str,
    from: f64,
    delta: f64,
    except: &[String],
) {
    for clip in clips {
        if clip.track_id != track_id
            || except.iter().any(|id| id == &clip.id)
            || clip.start + 1e-9 < from
        {
            continue;
        }
        clip.start = (clip.start + delta).max(0.0);
    }
}

fn fail(message: impl Into<String>) -> OpError {
    OpError {
        message: message.into(),
    }
}

pub fn add_track(state: &TimelineState, track: Track) -> Result<TimelineState, OpError> {
    if state.tracks.iter().any(|item| item.id == track.id) {
        return Err(fail("Track already exists"));
    }
    let mut next = state.clone();
    next.tracks.push(track);
    Ok(next)
}

pub fn remove_track(state: &TimelineState, track_id: &str) -> Result<TimelineState, OpError> {
    let track = state
        .tracks
        .iter()
        .find(|item| item.id == track_id)
        .ok_or_else(|| fail("Track not found"))?;
    if state
        .tracks
        .iter()
        .filter(|item| item.kind == track.kind)
        .count()
        <= 1
    {
        return Err(fail("Keep at least one track of each kind"));
    }
    if state.clips.iter().any(|clip| clip.track_id == track_id) {
        return Err(fail("Remove clips from the track before deleting it"));
    }
    let mut next = state.clone();
    next.tracks.retain(|item| item.id != track_id);
    Ok(next)
}

pub fn reorder_tracks(
    state: &TimelineState,
    track_ids: &[String],
) -> Result<TimelineState, OpError> {
    if track_ids.len() != state.tracks.len() {
        return Err(fail("Track order is incomplete"));
    }
    let mut ordered = Vec::new();
    for id in track_ids {
        let track = state
            .tracks
            .iter()
            .find(|item| item.id == *id)
            .ok_or_else(|| fail("Track not found"))?;
        ordered.push(track.clone());
    }
    let mut next = state.clone();
    next.tracks = ordered;
    Ok(next)
}

pub fn update_track(
    state: &TimelineState,
    track_id: &str,
    patch: &Value,
) -> Result<TimelineState, OpError> {
    if !state.tracks.iter().any(|track| track.id == track_id) {
        return Err(fail("Track not found"));
    }
    let mut next = state.clone();
    if let Some(track) = next.tracks.iter_mut().find(|item| item.id == track_id) {
        if let Some(muted) = patch.get("muted").and_then(Value::as_bool) {
            track.muted = Some(muted);
        }
        if let Some(solo) = patch.get("solo").and_then(Value::as_bool) {
            track.solo = Some(solo);
        }
        if let Some(locked) = patch.get("locked").and_then(Value::as_bool) {
            track.locked = Some(locked);
        }
        if let Some(hidden) = patch.get("hidden").and_then(Value::as_bool) {
            track.hidden = Some(hidden);
        }
        if let Some(name) = patch.get("name").and_then(Value::as_str) {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                track.name = trimmed.to_string();
            }
        }
        if let Some(eq) = patch.get("eq") {
            track.eq = Some(eq.clone());
        }
        if let Some(compressor) = patch.get("compressor") {
            track.compressor = Some(compressor.clone());
        }
        if let Some(gain) = patch.get("gain").and_then(Value::as_f64) {
            track.gain = Some(gain.clamp(0.0, 2.0));
        }
        if let Some(pan) = patch.get("pan").and_then(Value::as_f64) {
            track.pan = Some(pan.clamp(-1.0, 1.0));
        }
        if let Some(role) = patch.get("role").and_then(Value::as_str) {
            if role == "voice" || role == "music" {
                track.role = Some(role.to_string());
            }
        }
        if let Some(duck) = patch.get("duck").and_then(Value::as_bool) {
            track.duck = Some(duck);
        }
    }
    Ok(next)
}

pub fn ripple_delete(state: &TimelineState, ids: &[String]) -> Result<TimelineState, OpError> {
    let removing: Vec<TimelineClip> = state
        .clips
        .iter()
        .filter(|clip| ids.iter().any(|id| id == &clip.id))
        .cloned()
        .collect();
    if removing
        .iter()
        .any(|clip| track_locked(state, &clip.track_id))
    {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    next.clips
        .retain(|clip| !ids.iter().any(|id| id == &clip.id));
    let mut by_track: Vec<(String, Vec<TimelineClip>)> = Vec::new();
    for clip in removing {
        if let Some((_, list)) = by_track.iter_mut().find(|(id, _)| id == &clip.track_id) {
            list.push(clip);
        } else {
            by_track.push((clip.track_id.clone(), vec![clip]));
        }
    }
    for (track_id, mut clips) in by_track {
        clips.sort_by(|a, b| {
            b.start
                .partial_cmp(&a.start)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        for clip in clips {
            shift_after(
                &mut next.clips,
                &track_id,
                clip_end(&clip),
                -clip.duration,
                ids,
            );
        }
    }
    Ok(next)
}

pub fn ripple_trim(
    state: &TimelineState,
    clip_id: &str,
    edge: &str,
    time: f64,
    source: Option<f64>,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let min_dur = min_duration(state);
    let before_end = clip_end(&clip);
    let limit = source_duration(&clip, source);
    let mut updated = clip.clone();
    if edge == "start" {
        let max_start = clip.start + clip.duration - min_dur;
        let next_start = clamp(
            maybe_snap(state, time),
            (clip.start - clip.trim_in).max(0.0),
            max_start,
        );
        let delta = next_start - clip.start;
        updated.start = next_start;
        updated.trim_in = clip.trim_in + delta * crate::ops::clip_speed(&clip);
        updated.duration = clip.duration - delta;
    } else {
        let next_end = clamp(
            maybe_snap(state, time),
            clip.start + min_dur,
            clip.start + (limit - clip.trim_in),
        );
        updated.duration = next_end - clip.start;
        updated.trim_out = clip.trim_in + updated.duration * crate::ops::clip_speed(&clip);
    }
    if supports_visual_fade(updated.kind) && (clip.fade_in.is_some() || clip.fade_out.is_some()) {
        let (fade_in, fade_out) = clamp_fades(clip.fade_in, clip.fade_out, updated.duration);
        updated.fade_in = Some(fade_in);
        updated.fade_out = Some(fade_out);
    }
    let delta = clip_end(&updated) - before_end;
    let mut next = state.clone();
    for item in &mut next.clips {
        if item.id == clip.id {
            *item = updated.clone();
        }
    }
    if edge == "end" && delta.abs() > 1e-9 {
        shift_after(
            &mut next.clips,
            &clip.track_id,
            before_end,
            delta,
            std::slice::from_ref(&clip.id),
        );
    }
    Ok(next)
}

pub fn close_gap(
    state: &TimelineState,
    track_id: &str,
    time: f64,
) -> Result<TimelineState, OpError> {
    if track_locked(state, track_id) {
        return Err(fail("Track is locked"));
    }
    let time = maybe_snap(state, time);
    let mut later: Vec<&TimelineClip> = state
        .clips
        .iter()
        .filter(|clip| clip.track_id == track_id && clip.start >= time - 1e-9)
        .collect();
    later.sort_by(|a, b| {
        a.start
            .partial_cmp(&b.start)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    if later.is_empty() {
        return Err(fail("No gap to close"));
    }
    let previous = state
        .clips
        .iter()
        .filter(|clip| clip.track_id == track_id && clip_end(clip) <= time + 1e-9)
        .fold(0.0_f64, |max, clip| max.max(clip_end(clip)));
    let gap = later[0].start - previous;
    if gap <= 1e-6 {
        return Err(fail("No gap to close"));
    }
    let first = later[0].start;
    let mut next = state.clone();
    for clip in &mut next.clips {
        if clip.track_id == track_id && clip.start >= first - 1e-9 {
            clip.start -= gap;
        }
    }
    Ok(next)
}

fn clamp_crop(crop: &ClipCrop) -> ClipCrop {
    let x = clamp(if crop.x.is_finite() { crop.x } else { 0.0 }, 0.0, 0.99);
    let y = clamp(if crop.y.is_finite() { crop.y } else { 0.0 }, 0.0, 0.99);
    let w = clamp(if crop.w.is_finite() { crop.w } else { 1.0 }, 0.01, 1.0 - x);
    let h = clamp(if crop.h.is_finite() { crop.h } else { 1.0 }, 0.01, 1.0 - y);
    ClipCrop { x, y, w, h }
}

pub fn set_clip_transform(
    state: &TimelineState,
    clip_id: &str,
    patch: &Value,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .ok_or_else(|| fail("Clip not found"))?;
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    if let Some(item) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        if let Some(scale) = patch.get("scale").and_then(Value::as_f64) {
            item.scale = Some(clamp(scale, 0.05, 8.0));
        }
        if let Some(rotation) = patch.get("rotation").and_then(Value::as_f64) {
            item.rotation = Some(rotation);
        }
        if let Some(fit) = patch.get("fit").and_then(Value::as_str) {
            item.fit = Some(if fit == "fill" {
                "fill".into()
            } else {
                "fit".into()
            });
        }
        if let Some(crop) = patch.get("crop") {
            if let Ok(parsed) = serde_json::from_value::<ClipCrop>(crop.clone()) {
                item.crop = Some(clamp_crop(&parsed));
            }
        }
        if let Some(x) = patch.get("x").and_then(Value::as_f64) {
            item.x = Some(clamp(x, -1.0, 2.0));
        }
        if let Some(y) = patch.get("y").and_then(Value::as_f64) {
            item.y = Some(clamp(y, -1.0, 2.0));
        }
    }
    Ok(next)
}

pub fn reset_clip_transform(
    state: &TimelineState,
    clip_id: &str,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .ok_or_else(|| fail("Clip not found"))?;
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    if let Some(item) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        item.scale = None;
        item.rotation = None;
        item.crop = None;
        item.fit = None;
        if item.kind != ClipKind::Text {
            item.x = Some(0.5);
            item.y = Some(0.5);
        }
    }
    Ok(next)
}

pub fn reverse_clip(
    state: &TimelineState,
    clip_id: &str,
    reversed: bool,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .ok_or_else(|| fail("Clip not found"))?;
    if clip.kind != ClipKind::Video && clip.kind != ClipKind::Audio {
        return Err(fail("Only video and audio clips can be reversed"));
    }
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    if let Some(item) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        item.reversed = Some(reversed);
    }
    Ok(next)
}

pub fn detach_audio(
    state: &TimelineState,
    clip_id: &str,
    audio_clip: TimelineClip,
    link_group_id: Option<String>,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if clip.kind != ClipKind::Video {
        return Err(fail("Only video clips can detach audio"));
    }
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    if clip.mute_embedded_audio.unwrap_or(false) {
        return Err(fail("Audio is already detached"));
    }
    let audio_track = state
        .tracks
        .iter()
        .find(|track| track.kind == TrackKind::Audio && !track.locked.unwrap_or(false))
        .ok_or_else(|| fail("Add an unlocked audio track first"))?;
    let mut next = state.clone();
    for item in &mut next.clips {
        if item.id == clip.id {
            item.mute_embedded_audio = Some(true);
            item.volume = 0.0;
            if let Some(link) = &link_group_id {
                item.link_group_id = Some(link.clone());
            }
        }
    }
    let mut audio = audio_clip;
    if audio.track_id.is_empty() {
        audio.track_id = audio_track.id.clone();
    }
    audio.kind = ClipKind::Audio;
    audio.start = clip.start;
    audio.duration = clip.duration;
    audio.trim_in = clip.trim_in;
    audio.trim_out = clip.trim_out;
    audio.asset_id = clip.asset_id.clone();
    audio.reversed = clip.reversed;
    audio.link_group_id = link_group_id;
    next.clips.push(audio);
    Ok(next)
}

pub fn restore_audio(state: &TimelineState, clip_id: &str) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if !clip.mute_embedded_audio.unwrap_or(false) {
        return Err(fail("Audio is not detached"));
    }
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    next.clips.retain(|item| {
        !(item.kind == ClipKind::Audio
            && item.link_group_id.is_some()
            && item.link_group_id == clip.link_group_id
            && item.asset_id == clip.asset_id)
    });
    if let Some(item) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        item.mute_embedded_audio = Some(false);
        if item.volume == 0.0 {
            item.volume = 1.0;
        }
    }
    Ok(next)
}

pub fn link_clips(
    state: &TimelineState,
    ids: &[String],
    link_group_id: &str,
) -> Result<TimelineState, OpError> {
    if ids.len() < 2 {
        return Err(fail("Select at least two clips to link"));
    }
    if state
        .clips
        .iter()
        .any(|clip| ids.iter().any(|id| id == &clip.id) && track_locked(state, &clip.track_id))
    {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    for clip in &mut next.clips {
        if ids.iter().any(|id| id == &clip.id) {
            clip.link_group_id = Some(link_group_id.to_string());
        }
    }
    Ok(next)
}

pub fn unlink_clips(state: &TimelineState, ids: &[String]) -> Result<TimelineState, OpError> {
    let groups: Vec<String> = state
        .clips
        .iter()
        .filter(|clip| ids.iter().any(|id| id == &clip.id))
        .filter_map(|clip| clip.link_group_id.clone())
        .collect();
    let mut next = state.clone();
    for clip in &mut next.clips {
        if let Some(group) = &clip.link_group_id {
            if ids.iter().any(|id| id == &clip.id) || groups.iter().any(|item| item == group) {
                clip.link_group_id = None;
            }
        }
    }
    Ok(next)
}

pub fn insert_clip(
    state: &TimelineState,
    clip: TimelineClip,
    new_clip_ids: &[String],
) -> Result<TimelineState, OpError> {
    let track = state
        .tracks
        .iter()
        .find(|item| item.id == clip.track_id)
        .ok_or_else(|| fail("Track not found"))?;
    if track.locked.unwrap_or(false) {
        return Err(fail("Track is locked"));
    }
    if !compatible(&clip, track) {
        return Err(fail("Clip kind does not match the track"));
    }
    let mut incoming = clip;
    incoming.start = maybe_snap(state, incoming.start);
    let min_dur = min_duration(state);
    let mut next = state.clone();
    let mut prepared = Vec::with_capacity(next.clips.len() + 1);
    let mut split_index = 0usize;
    for item in next.clips {
        if item.track_id == incoming.track_id
            && item.start + 1e-9 < incoming.start
            && clip_end(&item) > incoming.start + 1e-9
        {
            let new_id = new_clip_ids
                .get(split_index)
                .cloned()
                .unwrap_or_else(|| format!("{}__ins", item.id));
            split_index += 1;
            if let Some((left, right)) = split_at(&item, incoming.start, &new_id, min_dur) {
                prepared.push(left);
                prepared.push(right);
                continue;
            }
        }
        prepared.push(item);
    }
    next.clips = prepared;
    shift_after(
        &mut next.clips,
        &incoming.track_id,
        incoming.start,
        incoming.duration,
        &[],
    );
    next.clips.push(incoming);
    Ok(next)
}

fn split_at(
    clip: &TimelineClip,
    time: f64,
    new_id: &str,
    min_dur: f64,
) -> Option<(TimelineClip, TimelineClip)> {
    let offset = time - clip.start;
    if offset < min_dur || clip.duration - offset < min_dur {
        return None;
    }
    let mut left = clip.clone();
    left.duration = offset;
    left.trim_out = clip.trim_in + offset * crate::ops::clip_speed(clip);
    let mut right = clip.clone();
    right.id = new_id.to_string();
    right.start = time;
    right.duration = clip.duration - offset;
    right.trim_in = clip.trim_in + offset * crate::ops::clip_speed(clip);
    if supports_visual_fade(clip.kind) && (clip.fade_in.is_some() || clip.fade_out.is_some()) {
        let (fade_in, _) = clamp_fades(clip.fade_in, Some(0.0), offset);
        left.fade_in = Some(fade_in);
        left.fade_out = Some(0.0);
        let (_, fade_out) = clamp_fades(Some(0.0), clip.fade_out, clip.duration - offset);
        right.fade_in = Some(0.0);
        right.fade_out = Some(fade_out);
    }
    Some((left, right))
}

pub fn overwrite_clip(
    state: &TimelineState,
    incoming: TimelineClip,
    new_clip_ids: &[String],
) -> Result<TimelineState, OpError> {
    let track = state
        .tracks
        .iter()
        .find(|item| item.id == incoming.track_id)
        .ok_or_else(|| fail("Track not found"))?;
    if track.locked.unwrap_or(false) {
        return Err(fail("Track is locked"));
    }
    let mut clip = incoming;
    clip.start = maybe_snap(state, clip.start);
    let start = clip.start;
    let end = clip.start + clip.duration;
    let min_dur = min_duration(state);
    let mut next_clips = Vec::new();
    let mut id_index = 0;
    for item in &state.clips {
        if item.track_id != clip.track_id {
            next_clips.push(item.clone());
            continue;
        }
        let stop = clip_end(item);
        if stop <= start + 1e-9 || item.start >= end - 1e-9 {
            next_clips.push(item.clone());
            continue;
        }
        if item.start >= start - 1e-9 && stop <= end + 1e-9 {
            continue;
        }
        if item.start < start && stop > end {
            let left_id = new_clip_ids.get(id_index).cloned();
            id_index += 1;
            let right_id = new_clip_ids.get(id_index).cloned();
            id_index += 1;
            let (Some(_left_id), Some(right_id)) = (left_id, right_id) else {
                return Err(fail("Overwrite needs extra clip ids"));
            };
            let Some((left, mid)) = split_at(item, start, &right_id, min_dur) else {
                return Err(fail(
                    "Overwrite would leave a clip shorter than the minimum duration",
                ));
            };
            let Some((_discard, right)) = split_at(&mid, end, &right_id, min_dur) else {
                return Err(fail(
                    "Overwrite would leave a clip shorter than the minimum duration",
                ));
            };
            next_clips.push(left);
            next_clips.push(right);
            continue;
        }
        if item.start < start && stop > start {
            let duration = start - item.start;
            if duration < min_dur {
                continue;
            }
            let mut trimmed = item.clone();
            trimmed.duration = duration;
            trimmed.trim_out = item.trim_in + duration * crate::ops::clip_speed(item);
            next_clips.push(trimmed);
            continue;
        }
        if item.start < end && stop > end {
            let delta = end - item.start;
            let duration = stop - end;
            if duration < min_dur {
                continue;
            }
            let mut trimmed = item.clone();
            trimmed.start = end;
            trimmed.duration = duration;
            trimmed.trim_in = item.trim_in + delta * crate::ops::clip_speed(item);
            next_clips.push(trimmed);
        }
    }
    next_clips.push(clip);
    let mut next = state.clone();
    next.clips = next_clips;
    Ok(next)
}

pub fn append_clip(state: &TimelineState, clip: TimelineClip) -> Result<TimelineState, OpError> {
    let track = state
        .tracks
        .iter()
        .find(|item| item.id == clip.track_id)
        .ok_or_else(|| fail("Track not found"))?;
    if track.locked.unwrap_or(false) {
        return Err(fail("Track is locked"));
    }
    let end = state
        .clips
        .iter()
        .filter(|item| item.track_id == clip.track_id)
        .fold(0.0_f64, |max, item| max.max(clip_end(item)));
    let mut incoming = clip;
    incoming.start = maybe_snap(state, end);
    let mut next = state.clone();
    next.clips.push(incoming);
    Ok(next)
}

pub fn slip_clip(
    state: &TimelineState,
    clip_id: &str,
    delta: f64,
    source: Option<f64>,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let limit = source_duration(&clip, source);
    let max_in = (limit - clip.duration).max(0.0);
    let next_in = clamp(
        clip.trim_in + delta * crate::ops::clip_speed(&clip),
        0.0,
        max_in,
    );
    let mut next = state.clone();
    if let Some(item) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        item.trim_in = next_in;
        item.trim_out = next_in + clip.duration * crate::ops::clip_speed(&clip);
    }
    Ok(next)
}

fn neighbors<'a>(
    clips: &'a [TimelineClip],
    clip: &TimelineClip,
) -> (Option<&'a TimelineClip>, Option<&'a TimelineClip>) {
    let mut same: Vec<&TimelineClip> = clips
        .iter()
        .filter(|item| item.track_id == clip.track_id)
        .collect();
    same.sort_by(|a, b| {
        a.start
            .partial_cmp(&b.start)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let index = same.iter().position(|item| item.id == clip.id);
    match index {
        Some(i) => (
            if i > 0 { Some(same[i - 1]) } else { None },
            same.get(i + 1).copied(),
        ),
        None => (None, None),
    }
}

pub fn slide_clip(
    state: &TimelineState,
    clip_id: &str,
    start: f64,
    source_durations: &Value,
) -> Result<TimelineState, OpError> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if track_locked(state, &clip.track_id) {
        return Err(fail("Track is locked"));
    }
    let (prev, following) = neighbors(&state.clips, &clip);
    let (Some(prev), Some(following)) = (prev, following) else {
        return Err(fail("Slide needs clips on both sides"));
    };
    let prev = prev.clone();
    let following = following.clone();
    let delta = maybe_snap(state, start) - clip.start;
    let prev_source = source_durations.get(&prev.id).and_then(Value::as_f64);
    let next_source = source_durations.get(&following.id).and_then(Value::as_f64);
    let prev_limit = source_duration(&prev, prev_source);
    let _next_limit = source_duration(&following, next_source);
    let prev_duration = prev.duration + delta;
    let next_duration = following.duration - delta;
    let min_dur = min_duration(state);
    if prev_duration < min_dur || next_duration < min_dur {
        return Err(fail("Slide would shrink a clip below the minimum duration"));
    }
    if prev.trim_in + prev_duration > prev_limit + 1e-9 {
        return Err(fail("Slide exceeds the previous clip source"));
    }
    if following.trim_in + delta < -1e-9 {
        return Err(fail("Slide exceeds the next clip source"));
    }
    let mut next = state.clone();
    for item in &mut next.clips {
        if item.id == prev.id {
            item.duration = prev_duration;
            item.trim_out = item.trim_in + prev_duration * crate::ops::clip_speed(item);
        } else if item.id == clip.id {
            item.start = clip.start + delta;
        } else if item.id == following.id {
            item.start = following.start + delta;
            item.duration = next_duration;
            item.trim_in = following.trim_in + delta * crate::ops::clip_speed(item);
        }
    }
    Ok(next)
}

pub fn roll_trim(
    state: &TimelineState,
    left_id: &str,
    right_id: &str,
    time: f64,
    source_durations: &Value,
) -> Result<TimelineState, OpError> {
    let left = state
        .clips
        .iter()
        .find(|item| item.id == left_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    let right = state
        .clips
        .iter()
        .find(|item| item.id == right_id)
        .cloned()
        .ok_or_else(|| fail("Clip not found"))?;
    if left.track_id != right.track_id {
        return Err(fail("Roll needs two clips on the same track"));
    }
    if track_locked(state, &left.track_id) || track_locked(state, &right.track_id) {
        return Err(fail("Track is locked"));
    }
    if (clip_end(&left) - right.start).abs() > 1e-4 {
        return Err(fail("Roll needs adjacent clips"));
    }
    let time = maybe_snap(state, time);
    let left_limit = source_duration(
        &left,
        source_durations.get(&left.id).and_then(Value::as_f64),
    );
    let right_limit = source_duration(
        &right,
        source_durations.get(&right.id).and_then(Value::as_f64),
    );
    let left_duration = time - left.start;
    let right_duration = clip_end(&right) - time;
    let min_dur = min_duration(state);
    if left_duration < min_dur || right_duration < min_dur {
        return Err(fail("Roll would shrink a clip below the minimum duration"));
    }
    if left.trim_in + left_duration > left_limit + 1e-9 {
        return Err(fail("Roll exceeds the left clip source"));
    }
    let right_delta = time - right.start;
    if right.trim_in + right_delta < -1e-9 || right.trim_out > right_limit + 1e-9 {
        return Err(fail("Roll exceeds the right clip source"));
    }
    let mut next = state.clone();
    for item in &mut next.clips {
        if item.id == left.id {
            item.duration = left_duration;
            item.trim_out = item.trim_in + left_duration * crate::ops::clip_speed(item);
        } else if item.id == right.id {
            item.start = time;
            item.duration = right_duration;
            item.trim_in = right.trim_in + right_delta * crate::ops::clip_speed(item);
        }
    }
    Ok(next)
}

pub fn paste_attributes(
    state: &TimelineState,
    ids: &[String],
    attributes: &Value,
) -> Result<TimelineState, OpError> {
    if state
        .clips
        .iter()
        .any(|clip| ids.iter().any(|id| id == &clip.id) && track_locked(state, &clip.track_id))
    {
        return Err(fail("Track is locked"));
    }
    let mut next = state.clone();
    for clip in &mut next.clips {
        if !ids.iter().any(|id| id == &clip.id) {
            continue;
        }
        if supports_visual_fade(clip.kind) {
            if let Some(opacity) = attributes.get("opacity").and_then(Value::as_f64) {
                clip.opacity = clamp(opacity, 0.0, 1.0);
            }
            let fade_in = attributes.get("fadeIn").and_then(Value::as_f64);
            let fade_out = attributes.get("fadeOut").and_then(Value::as_f64);
            if fade_in.is_some() || fade_out.is_some() {
                let (next_in, next_out) = clamp_fades(
                    fade_in.or(clip.fade_in),
                    fade_out.or(clip.fade_out),
                    clip.duration,
                );
                clip.fade_in = Some(next_in);
                clip.fade_out = Some(next_out);
                clip.fade_in_range = None;
                clip.fade_out_range = None;
            }
        }
        if clip.kind != ClipKind::Text && clip.kind != ClipKind::Image {
            if let Some(volume) = attributes.get("volume").and_then(Value::as_f64) {
                clip.volume = volume;
            }
        }
        if clip.kind == ClipKind::Text {
            if let Some(font_size) = attributes.get("fontSize").and_then(Value::as_f64) {
                clip.font_size = Some(font_size);
            }
            if let Some(color) = attributes.get("color").and_then(Value::as_str) {
                clip.color = Some(color.to_string());
            }
            if let Some(x) = attributes.get("x").and_then(Value::as_f64) {
                clip.x = Some(x);
            }
            if let Some(y) = attributes.get("y").and_then(Value::as_f64) {
                clip.y = Some(y);
            }
        }
        if matches!(
            clip.kind,
            ClipKind::Video | ClipKind::Image | ClipKind::Generated
        ) {
            if let Some(scale) = attributes.get("scale").and_then(Value::as_f64) {
                clip.scale = Some(scale);
            }
            if let Some(rotation) = attributes.get("rotation").and_then(Value::as_f64) {
                clip.rotation = Some(rotation);
            }
            if let Some(x) = attributes.get("x").and_then(Value::as_f64) {
                clip.x = Some(x);
            }
            if let Some(y) = attributes.get("y").and_then(Value::as_f64) {
                clip.y = Some(y);
            }
        }
    }
    Ok(next)
}

fn normalize_clip(clip: &mut TimelineClip, fps: f64) {
    let min_dur = MIN_CLIP_DURATION.max(1.0 / fps);
    let end = snap_to_frame(clip.start + clip.duration, fps);
    clip.start = snap_to_frame(clip.start, fps).max(0.0);
    clip.duration = (end - clip.start).max(min_dur);
    clip.trim_in = snap_to_frame(clip.trim_in, fps).max(0.0);
    clip.trim_out = clip.trim_in + clip.duration * crate::ops::clip_speed(clip);
}

pub fn set_frame_rate(state: &TimelineState, frame_rate: f64) -> TimelineState {
    let fps = normalize_frame_rate(frame_rate);
    let mut next = state.clone();
    next.frame_rate = Some(fps);
    for clip in &mut next.clips {
        normalize_clip(clip, fps);
    }
    next.playhead = snap_to_frame(next.playhead, fps);
    if let Some(inn) = next.in_point {
        next.in_point = Some(snap_to_frame(inn, fps));
    }
    if let Some(out) = next.out_point {
        next.out_point = Some(snap_to_frame(out, fps));
    }
    next
}

pub fn set_in_out(
    state: &TimelineState,
    in_point: Option<f64>,
    out_point: Option<f64>,
) -> Result<TimelineState, OpError> {
    let fps = state.frame_rate;
    let inn = in_point.map(|value| fps.map(|rate| snap_to_frame(value, rate)).unwrap_or(value));
    let out = out_point.map(|value| fps.map(|rate| snap_to_frame(value, rate)).unwrap_or(value));
    if let (Some(inn), Some(out)) = (inn, out) {
        if out <= inn {
            return Err(fail("Out point must be after the in point"));
        }
    }
    let mut next = state.clone();
    next.in_point = inn;
    next.out_point = out;
    Ok(next)
}

pub fn clear_in_out(state: &TimelineState) -> TimelineState {
    let mut next = state.clone();
    next.in_point = None;
    next.out_point = None;
    next
}

pub fn normalize_frames(state: &TimelineState) -> TimelineState {
    let fps = state.frame_rate.unwrap_or(30.0);
    let mut next = state.clone();
    next.frame_rate = Some(fps);
    for clip in &mut next.clips {
        normalize_clip(clip, fps);
    }
    for marker in &mut next.markers {
        marker.time = snap_to_frame(marker.time, fps);
    }
    next.playhead = snap_to_frame(next.playhead, fps);
    next
}

pub fn ripple_delete_range(
    state: &TimelineState,
    start: f64,
    end: f64,
) -> Result<TimelineState, OpError> {
    if !start.is_finite() || !end.is_finite() || end <= start {
        return Err(fail("Range end must be after the range start"));
    }
    if state
        .tracks
        .iter()
        .any(|track| track.locked.unwrap_or(false))
    {
        return Err(fail("Track is locked"));
    }
    let duration = end - start;
    let min_dur = min_duration(state);
    let mut next = state.clone();
    let mut rebuilt: Vec<TimelineClip> = Vec::new();
    let mut split_index = 0;
    for clip in &state.clips {
        let clip_end = clip.end();
        if clip_end <= start + 1e-9 || clip.start >= end - 1e-9 {
            let mut kept = clip.clone();
            if kept.start >= end - 1e-9 {
                kept.start = (kept.start - duration).max(0.0);
            }
            rebuilt.push(kept);
            continue;
        }
        if clip.start >= start - 1e-9 && clip_end <= end + 1e-9 {
            continue;
        }
        if clip.start < start && clip_end > end {
            let left_dur = start - clip.start;
            let right_dur = clip_end - end;
            if left_dur + 1e-9 >= min_dur {
                let mut left = clip.clone();
                left.duration = left_dur;
                left.trim_out = clip.trim_in + left_dur * crate::ops::clip_speed(clip);
                rebuilt.push(left);
            }
            if right_dur + 1e-9 >= min_dur {
                split_index += 1;
                let mut right = clip.clone();
                right.id = format!("{}__range{}", clip.id, split_index);
                right.start = start;
                right.duration = right_dur;
                right.trim_in = clip.trim_in + (end - clip.start) * crate::ops::clip_speed(clip);
                rebuilt.push(right);
            }
            continue;
        }
        if clip.start < start {
            let left_dur = start - clip.start;
            if left_dur + 1e-9 >= min_dur {
                let mut left = clip.clone();
                left.duration = left_dur;
                left.trim_out = clip.trim_in + left_dur * crate::ops::clip_speed(clip);
                rebuilt.push(left);
            }
            continue;
        }
        let right_dur = clip_end - end;
        if right_dur + 1e-9 >= min_dur {
            let mut right = clip.clone();
            right.start = start;
            right.duration = right_dur;
            right.trim_in = clip.trim_in + (end - clip.start) * crate::ops::clip_speed(clip);
            rebuilt.push(right);
        }
    }
    next.clips = rebuilt;
    if next.playhead > end {
        next.playhead -= duration;
    } else if next.playhead > start {
        next.playhead = start;
    }
    Ok(next)
}

pub fn clip_locked(state: &TimelineState, clip_id: &str) -> bool {
    state
        .clips
        .iter()
        .find(|clip| clip.id == clip_id)
        .map(|clip| track_locked(state, &clip.track_id))
        .unwrap_or(false)
}

pub fn any_locked(state: &TimelineState, ids: &[String]) -> bool {
    state
        .clips
        .iter()
        .any(|clip| ids.iter().any(|id| id == &clip.id) && track_locked(state, &clip.track_id))
}
