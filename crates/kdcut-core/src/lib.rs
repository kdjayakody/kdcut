pub mod analysis;
mod fade;
pub mod keyframes;
pub mod model;
pub mod ops;
pub mod ops_ext;
pub mod probe;
mod protocol;
pub mod session;
pub mod simd;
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

#[wasm_bindgen]
pub struct WasmEngineSession {
    inner: session::EngineSession,
}

#[wasm_bindgen]
impl WasmEngineSession {
    #[wasm_bindgen(constructor)]
    pub fn new(state_json: &str) -> Result<WasmEngineSession, String> {
        Ok(Self {
            inner: session::EngineSession::load(state_json)?,
        })
    }

    pub fn apply(&mut self, command_json: &str) -> String {
        self.inner.apply(command_json)
    }

    #[wasm_bindgen(js_name = apply_batch)]
    pub fn apply_batch(&mut self, commands_json: &str) -> String {
        self.inner.apply_batch(commands_json)
    }

    pub fn snapshot(&self) -> String {
        self.inner.snapshot_json()
    }

    pub fn query(&self, query: &str) -> String {
        self.inner.query(query)
    }

    pub fn revision(&self) -> u32 {
        self.inner.revision() as u32
    }
}

#[wasm_bindgen(js_name = probe_media)]
pub fn probe_media_js(bytes: &[u8]) -> String {
    serde_json::to_string(&probe::probe_bytes(bytes)).unwrap_or_else(|_| "{}".to_string())
}

#[wasm_bindgen(js_name = mix_pcm)]
pub fn mix_pcm_js(left: &[f32], right: &[f32], gain_l: f32, gain_r: f32) -> Vec<f32> {
    simd::mix_pcm(left, right, gain_l, gain_r)
}

#[wasm_bindgen(js_name = simd_enabled)]
pub fn simd_enabled_js() -> bool {
    simd::simd_enabled()
}

#[wasm_bindgen(js_name = plan_render_segments)]
pub fn plan_render_segments_js(state_json: &str, start: f64, end: f64) -> String {
    let state: model::TimelineState =
        serde_json::from_str(state_json).unwrap_or(model::TimelineState {
            clips: vec![],
            tracks: vec![],
            markers: vec![],
            transitions: vec![],
            playhead: 0.0,
            frame_rate: None,
            in_point: None,
            out_point: None,
        });
    serde_json::to_string(&analysis::plan_render_segments(&state, start, end, 1.0))
        .unwrap_or_else(|_| "[]".to_string())
}

#[wasm_bindgen(js_name = plan_smart_export)]
pub fn plan_smart_export_js(state_json: &str, start: f64, duration: f64) -> String {
    let state: model::TimelineState =
        serde_json::from_str(state_json).unwrap_or(model::TimelineState {
            clips: vec![],
            tracks: vec![],
            markers: vec![],
            transitions: vec![],
            playhead: 0.0,
            frame_rate: None,
            in_point: None,
            out_point: None,
        });
    serde_json::to_string(&analysis::plan_smart_export(&state, start, duration))
        .unwrap_or_else(|_| "[]".to_string())
}

#[wasm_bindgen(js_name = thread_count)]
pub fn thread_count_js() -> u32 {
    1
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
            deinterlace: None,
            target_framing: None,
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
