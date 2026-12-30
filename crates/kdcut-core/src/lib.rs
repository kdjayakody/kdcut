mod fade;
pub mod keyframes;
pub mod model;
pub mod ops;
pub mod ops_ext;
pub mod otio;
mod protocol;
mod time;

use wasm_bindgen::prelude::*;

pub use model::{
    clip_at_time, seek_limit, timeline_duration, ClipKind, ProjectSnapshot, TimelineClip,
    TimelineMarker, TimelineState, Track,
};
pub use protocol::{apply_command_json, parse_snapshot_json, query_json, PROTOCOL_VERSION};
pub use time::{clamp, snap_time, MIN_CLIP_DURATION};

#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[wasm_bindgen]
pub fn protocol_version() -> u32 {
    PROTOCOL_VERSION
}

#[wasm_bindgen(js_name = clamp)]
pub fn clamp_js(value: f64, min: f64, max: f64) -> f64 {
    clamp(value, min, max)
}

#[wasm_bindgen(js_name = snap_time)]
pub fn snap_time_js(seconds: f64, step: f64) -> f64 {
    snap_time(seconds, if step == 0.0 { 0.01 } else { step })
}

#[wasm_bindgen(js_name = apply_command)]
pub fn apply_command_js(state_json: &str, command_json: &str) -> String {
    apply_command_json(state_json, command_json)
}

#[wasm_bindgen(js_name = query)]
pub fn query_js(state_json: &str, query: &str) -> String {
    query_json(state_json, query)
}

#[wasm_bindgen(js_name = parse_snapshot)]
pub fn parse_snapshot_js(json: &str) -> String {
    parse_snapshot_json(json)
}

#[wasm_bindgen(js_name = export_otio)]
pub fn export_otio_js(snapshot_json: &str) -> String {
    crate::otio::export_otio_json(snapshot_json)
        .unwrap_or_else(|err| format!("{{\"error\":\"{err}\"}}"))
}

#[wasm_bindgen(js_name = import_otio)]
pub fn import_otio_js(text: &str) -> String {
    match crate::otio::import_otio_json(text) {
        Ok(json) => json,
        Err(err) => format!("{{\"error\":\"{err}\"}}"),
    }
}

#[wasm_bindgen(js_name = export_edl)]
pub fn export_edl_js(snapshot_json: &str) -> String {
    crate::otio::export_edl_text(snapshot_json).unwrap_or_else(|err| format!("ERROR: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{ClipKind, TimelineClip};

    fn clip(id: &str, start: f64, duration: f64) -> TimelineClip {
        TimelineClip {
            id: id.to_string(),
            track_id: "track_video".to_string(),
            asset_id: Some("asset_v1".to_string()),
            kind: ClipKind::Video,
            name: "clip.mp4".to_string(),
            start,
            duration,
            trim_in: 0.0,
            trim_out: duration,
            volume: 1.0,
            channels: None,
            opacity: 1.0,
            fade_in_range: None,
            fade_out_range: None,
            fade_in: None,
            fade_out: None,
            text: None,
            font_size: None,
            color: None,
            label_color: None,
            x: None,
            y: None,
            scale: None,
            rotation: None,
            crop: None,
            fit: None,
            reversed: None,
            speed: None,
            preserve_pitch: None,
            eq: None,
            compressor: None,
            mute_embedded_audio: None,
            link_group_id: None,
            keyframes: None,
            denoise_luma: None,
            denoise_chroma: None,
            voice: None,
            audio_denoise: None,
            normalize_gain: None,
            enhance_scale: None,
            slow_mo_mode: None,
            stabilize: None,
            stabilize_cache: None,
            multicam_group_id: None,
            multicam_angle: None,
        }
    }

    #[test]
    fn clamp_and_snap_match_the_typescript_helpers() {
        assert_eq!(clamp(-5.0, 0.0, 10.0), 0.0);
        assert_eq!(clamp(15.0, 0.0, 10.0), 10.0);
        assert_eq!(clamp(4.0, 0.0, 10.0), 4.0);
        assert!((snap_time(1.236, 0.01) - 1.24).abs() < 1e-9);
        assert!((snap_time(1.234, 0.01) - 1.23).abs() < 1e-9);
    }

    #[test]
    fn split_keeps_minimum_sides_and_selects_the_right_half_fields() {
        let state = TimelineState {
            clips: vec![clip("clip_1", 0.0, 5.0)],
            tracks: vec![],
            markers: vec![],
            transitions: vec![],
            playhead: 2.0,
            frame_rate: None,
            in_point: None,
            out_point: None,
        };
        let (next, message) = crate::ops::split_clip(&state, "clip_1", 2.0, "clip_2").unwrap();
        assert_eq!(message, "Clip split at playhead");
        assert_eq!(next.clips.len(), 2);
        assert_eq!(next.clips[0].duration, 2.0);
        assert_eq!(next.clips[1].start, 2.0);
        assert_eq!(next.clips[1].trim_in, 2.0);
        assert!(crate::ops::split_clip(&state, "clip_1", 0.05, "clip_2").is_err());
    }

    #[test]
    fn split_snaps_to_the_project_frame_when_a_rate_is_set() {
        let state = TimelineState {
            clips: vec![clip("clip_1", 0.0, 12.0)],
            tracks: vec![],
            markers: vec![],
            transitions: vec![],
            playhead: 10.89,
            frame_rate: Some(30.0),
            in_point: None,
            out_point: None,
        };
        let (next, _) = crate::ops::split_clip(&state, "clip_1", 10.89, "clip_2").unwrap();
        let expected = (10.89 * 30.0_f64).round() / 30.0;
        assert!((next.clips[1].start - expected).abs() < 1e-9);
        assert!((next.clips[0].duration - expected).abs() < 1e-9);
        assert!((next.clips[0].start + next.clips[0].duration - next.clips[1].start).abs() < 1e-9);
    }

    #[test]
    fn duration_is_at_least_one_second() {
        assert_eq!(timeline_duration(&[]), 1.0);
        assert_eq!(timeline_duration(&[clip("clip_1", 0.0, 5.0)]), 5.0);
    }
}
