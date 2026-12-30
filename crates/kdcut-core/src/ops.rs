use crate::fade::{clamp_fade_duration, clamp_fades, slice_fades, supports_visual_fade};
use crate::model::{seek_limit, timeline_duration, TimelineClip, TimelineMarker, TimelineState};
use crate::time::{clamp, finite_or, snap_time, MIN_CLIP_DURATION};

#[derive(Clone, Debug, PartialEq)]
pub struct OpError {
    pub message: String,
}

impl OpError {
    fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

pub type OpResult<T> = Result<T, OpError>;

pub fn clip_speed(clip: &TimelineClip) -> f64 {
    match clip.speed {
        Some(speed) if speed.is_finite() => clamp(speed, 0.25, 4.0),
        _ => 1.0,
    }
}

fn source_duration(clip: &TimelineClip, source_duration: Option<f64>) -> f64 {
    if clip.unbounded_source() {
        f64::INFINITY
    } else {
        source_duration.unwrap_or(clip.trim_out)
    }
}

pub fn split_clip(
    state: &TimelineState,
    clip_id: &str,
    playhead: f64,
    new_clip_id: &str,
) -> OpResult<(TimelineState, String)> {
    let clip = state
        .clips
        .iter()
        .find(|item| item.id == clip_id)
        .ok_or_else(|| OpError::new("Clip not found"))?;
    let playhead = match state.frame_rate {
        Some(fps) if fps > 0.0 => crate::ops_ext::snap_to_frame(playhead, fps),
        _ => playhead,
    };
    let offset = playhead - clip.start;
    let tolerance = f64::EPSILON * playhead.max(clip.start + clip.duration).max(1.0) * 2.0;
    if offset.min(clip.duration - offset) + tolerance < MIN_CLIP_DURATION {
        return Err(OpError::new(format!(
            "Each side of the split must be at least {MIN_CLIP_DURATION} s long."
        )));
    }

    let has_fades =
        supports_visual_fade(clip.kind) && (clip.fade_in.is_some() || clip.fade_out.is_some());
    let right_duration = clip.duration - offset;
    let (left_keys, right_keys) = crate::keyframes::split_keyframes(clip, offset);
    let mut left = clip.clone();
    left.duration = offset;
    left.trim_out = crate::speed_ramp::split_trim_points(clip, offset).0;
    left.keyframes = left_keys;
    let mut right = clip.clone();
    right.id = new_clip_id.to_string();
    right.start = playhead;
    right.duration = right_duration;
    right.trim_in = crate::speed_ramp::split_trim_points(clip, offset).1;
    right.keyframes = right_keys;
    if has_fades {
        let (fade_in, fade_in_range, fade_out, fade_out_range) = slice_fades(clip, 0.0, offset);
        left.fade_in = Some(fade_in);
        left.fade_in_range = fade_in_range;
        left.fade_out = Some(fade_out);
        left.fade_out_range = fade_out_range;
        let (fade_in, fade_in_range, fade_out, fade_out_range) =
            slice_fades(clip, offset, clip.duration);
        right.fade_in = Some(fade_in);
        right.fade_in_range = fade_in_range;
        right.fade_out = Some(fade_out);
        right.fade_out_range = fade_out_range;
    }

    let mut next = state.clone();
    next.clips = state
        .clips
        .iter()
        .flat_map(|item| {
            if item.id == clip_id {
                vec![left.clone(), right.clone()]
            } else {
                vec![item.clone()]
            }
        })
        .collect();
    Ok((next, "Clip split at playhead".to_string()))
}

pub fn trim_clip(
    state: &TimelineState,
    clip_id: &str,
    edge: &str,
    time: f64,
    source: Option<f64>,
) -> OpResult<TimelineState> {
    let mut next = state.clone();
    let Some(clip) = next.clips.iter_mut().find(|item| item.id == clip_id) else {
        return Ok(next);
    };
    let source_duration = source_duration(clip, source);
    if edge == "start" {
        let max_start = clip.start + clip.duration - MIN_CLIP_DURATION;
        let next_start = clamp(
            time,
            (clip.start - clip.trim_in / clip_speed(clip)).max(0.0),
            max_start,
        );
        let delta = next_start - clip.start;
        let next_duration = clip.duration - delta;
        clip.start = next_start;
        if crate::speed_ramp::has_speed_ramp(clip) {
            clip.trim_in += crate::speed_ramp::source_offset_at_timeline(clip, delta);
        } else {
            clip.trim_in += delta * clip_speed(clip);
        }
        clip.duration = next_duration;
        clip.keyframes = crate::keyframes::trim_keyframes(clip, "start", delta, next_duration);
        if supports_visual_fade(clip.kind) && (clip.fade_in.is_some() || clip.fade_out.is_some()) {
            let (fade_in, fade_out) = clamp_fades(clip.fade_in, clip.fade_out, next_duration);
            clip.fade_in = Some(fade_in);
            clip.fade_out = Some(fade_out);
        }
    } else {
        let next_end = clamp(
            time,
            clip.start + MIN_CLIP_DURATION,
            clip.start
                + if crate::speed_ramp::has_speed_ramp(clip) {
                    crate::speed_ramp::timeline_duration_for_clip(&TimelineClip {
                        trim_out: source_duration,
                        ..clip.clone()
                    })
                } else {
                    (source_duration - clip.trim_in) / clip_speed(clip)
                },
        );
        let duration = next_end - clip.start;
        clip.duration = duration;
        clip.trim_out = if crate::speed_ramp::has_speed_ramp(clip) {
            clip.trim_in + crate::speed_ramp::source_offset_at_timeline(clip, duration)
        } else {
            clip.trim_in + duration * clip_speed(clip)
        };
        clip.keyframes = crate::keyframes::trim_keyframes(clip, "end", 0.0, duration);
        if supports_visual_fade(clip.kind) && (clip.fade_in.is_some() || clip.fade_out.is_some()) {
            let (fade_in, fade_out) = clamp_fades(clip.fade_in, clip.fade_out, duration);
            clip.fade_in = Some(fade_in);
            clip.fade_out = Some(fade_out);
        }
    }
    clamp_playhead_to_duration(&mut next);
    Ok(next)
}

pub fn move_clips(state: &TimelineState, updates: &[(String, f64)]) -> TimelineState {
    let mut next = state.clone();
    for clip in &mut next.clips {
        if let Some((_, start)) = updates.iter().find(|(id, _)| id == &clip.id) {
            clip.start = start.max(0.0);
        }
    }
    clamp_playhead_to_duration(&mut next);
    next
}

pub fn delete_clips(state: &TimelineState, ids: &[String]) -> TimelineState {
    let mut next = state.clone();
    next.clips
        .retain(|clip| !ids.iter().any(|id| id == &clip.id));
    clamp_playhead_to_duration(&mut next);
    next
}

pub fn add_clip(state: &TimelineState, clip: TimelineClip) -> TimelineState {
    let mut next = state.clone();
    next.clips.push(clip);
    next
}

pub fn replace_clips(state: &TimelineState, clips: Vec<TimelineClip>) -> TimelineState {
    let mut next = state.clone();
    next.clips = clips;
    clamp_playhead_to_duration(&mut next);
    next
}

#[derive(Clone, Debug, Default)]
pub struct ClipPatch {
    pub start: Option<f64>,
    pub duration: Option<f64>,
    pub trim_in: Option<f64>,
    pub trim_out: Option<f64>,
    pub volume: Option<f64>,
    /// `Some(None)` clears the channel mode back to stereo.
    pub channels: Option<Option<String>>,
    pub opacity: Option<f64>,
    pub fade_in: Option<f64>,
    pub fade_out: Option<f64>,
    pub font_size: Option<f64>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub scale: Option<f64>,
    pub rotation: Option<f64>,
    pub fit: Option<String>,
    pub crop: Option<crate::model::ClipCrop>,
    pub reversed: Option<bool>,
    pub speed: Option<f64>,
    pub preserve_pitch: Option<bool>,
    pub eq: Option<serde_json::Value>,
    pub compressor: Option<serde_json::Value>,
    pub mute_embedded_audio: Option<bool>,
    pub link_group_id: Option<Option<String>>,
    pub text: Option<String>,
    pub color: Option<String>,
    pub name: Option<String>,
    pub label_color: Option<Option<String>>,
    pub keyframes: Option<Option<serde_json::Value>>,
    pub denoise_luma: Option<f64>,
    pub denoise_chroma: Option<f64>,
    pub voice: Option<serde_json::Value>,
    pub audio_denoise: Option<f64>,
    pub normalize_gain: Option<f64>,
    pub enhance_scale: Option<f64>,
    pub slow_mo_mode: Option<String>,
    pub stabilize: Option<serde_json::Value>,
    pub stabilize_cache: Option<Option<String>>,
    pub multicam_group_id: Option<Option<String>>,
    pub multicam_angle: Option<f64>,
}

pub fn update_clip(
    state: &TimelineState,
    clip_id: &str,
    patch: &ClipPatch,
    source: Option<f64>,
) -> TimelineState {
    let mut next = state.clone();
    if let Some(clip) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        apply_clip_patch(clip, patch, source);
    }
    clamp_playhead_to_duration(&mut next);
    next
}

fn apply_clip_patch(clip: &mut TimelineClip, patch: &ClipPatch, source: Option<f64>) {
    let original = clip.clone();
    let source_duration = source_duration(clip, source);

    if let Some(start) = patch.start {
        clip.start = if start.is_finite() {
            start.max(0.0)
        } else {
            original.start
        };
    }
    if let Some(volume) = patch.volume {
        clip.volume = if volume.is_finite() {
            clamp(volume, 0.0, MAX_CLIP_VOLUME)
        } else {
            original.volume
        };
    }
    if let Some(channels) = &patch.channels {
        clip.channels = match channels {
            Some(mode) if is_channel_mode(mode) && mode != "stereo" => Some(mode.clone()),
            Some(_) => None,
            None => original.channels.clone(),
        };
    }
    if let Some(opacity) = patch.opacity {
        clip.opacity = if opacity.is_finite() {
            clamp(opacity, 0.0, 1.0)
        } else {
            original.opacity
        };
    }
    if let Some(font_size) = patch.font_size {
        clip.font_size = Some(if font_size.is_finite() {
            clamp(font_size, 12.0, 160.0)
        } else {
            original.font_size.unwrap_or(font_size)
        });
    }
    if let Some(x) = patch.x {
        let (min, max) = if clip.kind == crate::model::ClipKind::Text {
            (0.0, 1.0)
        } else {
            (-1.0, 2.0)
        };
        clip.x = Some(if x.is_finite() {
            clamp(x, min, max)
        } else {
            original.x.unwrap_or(x)
        });
    }
    if let Some(y) = patch.y {
        let (min, max) = if clip.kind == crate::model::ClipKind::Text {
            (0.0, 1.0)
        } else {
            (-1.0, 2.0)
        };
        clip.y = Some(if y.is_finite() {
            clamp(y, min, max)
        } else {
            original.y.unwrap_or(y)
        });
    }
    if let Some(scale) = patch.scale {
        clip.scale = Some(if scale.is_finite() {
            clamp(scale, 0.05, 8.0)
        } else {
            original.scale.unwrap_or(scale)
        });
    }
    if let Some(rotation) = patch.rotation {
        clip.rotation = Some(if rotation.is_finite() {
            rotation
        } else {
            original.rotation.unwrap_or(rotation)
        });
    }
    if let Some(fit) = &patch.fit {
        clip.fit = Some(if fit == "fill" {
            "fill".into()
        } else {
            "fit".into()
        });
    }
    if let Some(crop) = &patch.crop {
        let x = clamp(if crop.x.is_finite() { crop.x } else { 0.0 }, 0.0, 0.99);
        let y = clamp(if crop.y.is_finite() { crop.y } else { 0.0 }, 0.0, 0.99);
        clip.crop = Some(crate::model::ClipCrop {
            x,
            y,
            w: clamp(if crop.w.is_finite() { crop.w } else { 1.0 }, 0.01, 1.0 - x),
            h: clamp(if crop.h.is_finite() { crop.h } else { 1.0 }, 0.01, 1.0 - y),
        });
    }
    if let Some(reversed) = patch.reversed {
        clip.reversed = Some(reversed);
    }
    if let Some(preserve_pitch) = patch.preserve_pitch {
        clip.preserve_pitch = Some(preserve_pitch);
    }
    if let Some(eq) = &patch.eq {
        clip.eq = Some(eq.clone());
    }
    if let Some(compressor) = &patch.compressor {
        clip.compressor = Some(compressor.clone());
    }
    if let Some(speed) = patch.speed {
        let next_speed = if speed.is_finite() {
            clamp(speed, 0.25, 4.0)
        } else {
            clip_speed(clip)
        };
        let span = (clip.trim_out - clip.trim_in).max(MIN_CLIP_DURATION);
        clip.speed = Some(next_speed);
        clip.duration = (span / next_speed).max(MIN_CLIP_DURATION);
    }
    if let Some(mute) = patch.mute_embedded_audio {
        clip.mute_embedded_audio = Some(mute);
    }
    if let Some(link) = &patch.link_group_id {
        clip.link_group_id = link.clone();
    }
    if let Some(text) = &patch.text {
        clip.text = Some(text.clone());
    }
    if let Some(color) = &patch.color {
        clip.color = Some(color.clone());
    }
    if let Some(name) = &patch.name {
        clip.name = name.clone();
    }
    if let Some(label) = &patch.label_color {
        clip.label_color = label.clone();
    }
    if let Some(keys) = &patch.keyframes {
        clip.keyframes = keys
            .as_ref()
            .and_then(|value| crate::keyframes::sanitize_keyframes(value, clip.duration));
    }
    if let Some(value) = patch.denoise_luma {
        clip.denoise_luma = Some(clamp(value, 0.0, 1.0));
    }
    if let Some(value) = patch.denoise_chroma {
        clip.denoise_chroma = Some(clamp(value, 0.0, 1.0));
    }
    if let Some(voice) = &patch.voice {
        clip.voice = Some(voice.clone());
    }
    if let Some(value) = patch.audio_denoise {
        clip.audio_denoise = Some(clamp(value, 0.0, 1.0));
    }
    if let Some(value) = patch.normalize_gain {
        clip.normalize_gain = Some(clamp(value, 0.0, 8.0));
    }
    if let Some(value) = patch.enhance_scale {
        clip.enhance_scale = Some(if (value - 4.0).abs() < 0.1 {
            4.0
        } else if (value - 2.0).abs() < 0.1 {
            2.0
        } else {
            1.0
        });
    }
    if let Some(mode) = &patch.slow_mo_mode {
        clip.slow_mo_mode = Some(match mode.as_str() {
            "blend" => "blend".into(),
            "flow" => "flow".into(),
            _ => "sample".into(),
        });
    }
    if let Some(stabilize) = &patch.stabilize {
        clip.stabilize = Some(stabilize.clone());
    }
    if let Some(cache) = &patch.stabilize_cache {
        clip.stabilize_cache = cache.clone();
    }
    if let Some(group) = &patch.multicam_group_id {
        clip.multicam_group_id = group.clone();
    }
    if let Some(angle) = patch.multicam_angle {
        clip.multicam_angle = Some(angle.max(0.0));
    }
    if let Some(trim_in) = patch.trim_in {
        clip.trim_in = trim_in;
    }
    if let Some(trim_out) = patch.trim_out {
        clip.trim_out = trim_out;
    }
    if let Some(duration) = patch.duration {
        let valid_duration = finite_or(duration, original.duration);
        let speed = clip_speed(clip);
        let max_duration = MIN_CLIP_DURATION.max((source_duration - clip.trim_in) / speed);
        clip.duration = clamp(valid_duration, MIN_CLIP_DURATION, max_duration);
        clip.trim_out = clip.trim_in + clip.duration * speed;
    }
    if patch.trim_in.is_some() || patch.trim_out.is_some() {
        let raw_in = finite_or(clip.trim_in, original.trim_in);
        let raw_out = finite_or(clip.trim_out, original.trim_out);
        let limit = if patch.trim_out.is_none() {
            source_duration.min(raw_out)
        } else {
            source_duration
        };
        let max_trim_in = (limit - MIN_CLIP_DURATION).max(0.0);
        clip.trim_in = clamp(raw_in, 0.0, max_trim_in);
        clip.trim_out = clamp(raw_out, clip.trim_in + MIN_CLIP_DURATION, source_duration);
        clip.duration = if crate::speed_ramp::has_speed_ramp(clip) {
            crate::speed_ramp::timeline_duration_for_clip(clip)
        } else {
            (clip.trim_out - clip.trim_in) / clip_speed(clip)
        };
    }

    let touches_fade = patch.fade_in.is_some()
        || patch.fade_out.is_some()
        || original.fade_in.is_some()
        || original.fade_out.is_some();
    if supports_visual_fade(clip.kind) && touches_fade {
        if patch.fade_in.is_some() {
            clip.fade_in_range = None;
        }
        if patch.fade_out.is_some() {
            clip.fade_out_range = None;
        }
        let prev_in = original.fade_in.unwrap_or(0.0);
        let prev_out = original.fade_out.unwrap_or(0.0);
        if patch.fade_in.is_some() && patch.fade_out.is_none() {
            let requested = patch.fade_in.filter(|v| v.is_finite()).unwrap_or(prev_in);
            let next_in = clamp_fade_duration(Some(requested), clip.duration);
            clip.fade_in = Some(next_in);
            clip.fade_out = Some(clamp_fade_duration(Some(prev_out), clip.duration - next_in));
        } else if patch.fade_out.is_some() && patch.fade_in.is_none() {
            let requested = patch.fade_out.filter(|v| v.is_finite()).unwrap_or(prev_out);
            let next_out = clamp_fade_duration(Some(requested), clip.duration);
            clip.fade_out = Some(next_out);
            clip.fade_in = Some(clamp_fade_duration(Some(prev_in), clip.duration - next_out));
        } else if patch.fade_in.is_some() || patch.fade_out.is_some() {
            let raw_in = patch.fade_in.filter(|v| v.is_finite()).unwrap_or(prev_in);
            let raw_out = patch.fade_out.filter(|v| v.is_finite()).unwrap_or(prev_out);
            let (fade_in, fade_out) = clamp_fades(Some(raw_in), Some(raw_out), clip.duration);
            clip.fade_in = Some(fade_in);
            clip.fade_out = Some(fade_out);
        }
    } else if !supports_visual_fade(clip.kind) {
        clip.fade_in = original.fade_in;
        clip.fade_out = original.fade_out;
    }
}

pub fn set_clip_fade(
    state: &TimelineState,
    clip_id: &str,
    edge: &str,
    seconds: f64,
) -> TimelineState {
    let mut next = state.clone();
    if let Some(clip) = next.clips.iter_mut().find(|item| item.id == clip_id) {
        if !supports_visual_fade(clip.kind) {
            return next;
        }
        let prev_in = clip.fade_in.unwrap_or(0.0);
        let prev_out = clip.fade_out.unwrap_or(0.0);
        if edge == "in" {
            let next_in = clamp_fade_duration(Some(seconds), (clip.duration - prev_out).max(0.0));
            if next_in == prev_in && clip.fade_in.is_some() {
                return next;
            }
            clip.fade_in_range = None;
            clip.fade_in = Some(next_in);
        } else {
            let next_out = clamp_fade_duration(Some(seconds), (clip.duration - prev_in).max(0.0));
            if next_out == prev_out && clip.fade_out.is_some() {
                return next;
            }
            clip.fade_out_range = None;
            clip.fade_out = Some(next_out);
        }
    }
    next
}

pub fn set_clip_label_color(
    state: &TimelineState,
    ids: &[String],
    color: Option<String>,
) -> TimelineState {
    let mut next = state.clone();
    for clip in &mut next.clips {
        if ids.iter().any(|id| id == &clip.id) {
            clip.label_color = color.clone();
        }
    }
    clamp_playhead_to_duration(&mut next);
    next
}

pub fn add_marker(state: &TimelineState, marker: TimelineMarker) -> TimelineState {
    let mut next = state.clone();
    next.markers.push(marker);
    next.markers.sort_by(|a, b| {
        a.time
            .partial_cmp(&b.time)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    next
}

pub fn update_marker(
    state: &TimelineState,
    id: &str,
    time: Option<f64>,
    label: Option<String>,
    color: Option<String>,
) -> TimelineState {
    let mut next = state.clone();
    if let Some(marker) = next.markers.iter_mut().find(|item| item.id == id) {
        if let Some(time) = time {
            if time.is_finite() {
                marker.time = snap_time(time.max(0.0), 0.01);
            }
        }
        if let Some(label) = label {
            marker.label = label;
        }
        if let Some(color) = color {
            marker.color = color;
        }
    }
    next.markers.sort_by(|a, b| {
        a.time
            .partial_cmp(&b.time)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    next
}

pub fn delete_marker(state: &TimelineState, id: &str) -> TimelineState {
    let mut next = state.clone();
    next.markers.retain(|marker| marker.id != id);
    next
}

pub fn set_playhead(state: &TimelineState, time: f64) -> TimelineState {
    let mut next = state.clone();
    let limit = seek_limit(&next.clips, &next.markers);
    let snapped = match state.frame_rate {
        Some(fps) if fps > 0.0 => crate::ops_ext::snap_to_frame(time, fps),
        _ => time,
    };
    next.playhead = clamp(snapped, 0.0, limit);
    next
}

pub fn paste_clips(state: &TimelineState, clips: Vec<TimelineClip>) -> TimelineState {
    let mut next = state.clone();
    next.clips.extend(clips);
    next
}

fn clamp_playhead_to_duration(state: &mut TimelineState) {
    let end = timeline_duration(&state.clips);
    if state.playhead >= end {
        state.playhead = end;
    }
}

/// Clip volume can be boosted up to 400% (#301).
pub const MAX_CLIP_VOLUME: f64 = 4.0;

fn is_channel_mode(mode: &str) -> bool {
    matches!(mode, "stereo" | "mono" | "left" | "right" | "swap")
}
