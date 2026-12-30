//! Timeline invariants enforced after every generated edit:
//!
//! - clip.start >= 0
//! - clip.duration > 0
//! - clip.trimOut == clip.trimIn + clip.duration (within 1e-9) after trim/split/update
//! - video/audio clips keep trimIn + duration <= source duration
//! - playhead stays within [0, seekLimit]
//! - undo (inverse ReplaceTimeline) restores the previous clip list
//! - malformed snapshots never panic

use kdcut_core::model::{ClipKind, TimelineClip, TimelineState};
use kdcut_core::{apply_command_json, parse_snapshot_json};
use proptest::prelude::*;
use serde_json::json;

fn video(id: &str, start: f64, duration: f64) -> TimelineClip {
    TimelineClip {
        id: id.into(),
        track_id: "track_video".into(),
        asset_id: Some("asset_v1".into()),
        kind: ClipKind::Video,
        name: "clip.mp4".into(),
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
        flip_h: None,
        flip_v: None,
        brightness: None,
        contrast: None,
        saturation: None,
        grayscale: None,
    }
}

fn state_json(state: &TimelineState) -> String {
    serde_json::to_string(state).unwrap()
}

fn assert_invariants(state: &TimelineState, source: f64) {
    for clip in &state.clips {
        assert!(clip.start >= -1e-9, "start {}", clip.start);
        assert!(clip.duration > 0.0, "duration {}", clip.duration);
        assert!(
            (clip.trim_out - (clip.trim_in + clip.duration * clip.speed.unwrap_or(1.0))).abs()
                < 1e-6,
            "trim mismatch"
        );
        if matches!(clip.kind, ClipKind::Video | ClipKind::Audio) {
            assert!(
                clip.trim_in + clip.duration * clip.speed.unwrap_or(1.0) <= source + 1e-6,
                "trim exceeds source"
            );
        }
    }
    let duration = kdcut_core::timeline_duration(&state.clips);
    let seek = kdcut_core::seek_limit(&state.clips, &state.markers);
    assert!(state.playhead >= -1e-9);
    assert!(state.playhead <= seek + 1e-6);
    assert!(duration >= 1.0);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn random_edit_sequences_keep_invariants(
        moves in prop::collection::vec(-2.0f64..12.0, 1..8),
        trims in prop::collection::vec(0.0f64..6.0, 1..8),
        splits in prop::collection::vec(0.2f64..4.8, 0..4),
    ) {
        let source = 5.0;
        let mut state = TimelineState {
            clips: vec![video("clip_1", 0.0, 5.0)],
            tracks: vec![],
            markers: vec![],
            transitions: vec![],
            frame_rate: None,
            in_point: None,
            out_point: None,
            playhead: 0.0,
        };
        assert_invariants(&state, source);

        for (index, start) in moves.into_iter().enumerate() {
            let command = json!({
                "v": 1,
                "type": "MoveClip",
                "clipId": "clip_1",
                "start": start
            });
            let before = state.clone();
            let result: serde_json::Value =
                serde_json::from_str(&apply_command_json(&state_json(&state), &command.to_string())).unwrap();
            prop_assert_eq!(result["ok"].as_bool(), Some(true));
            state = serde_json::from_value(result["timeline"].clone()).unwrap();
            assert_invariants(&state, source);

            let undone: serde_json::Value = serde_json::from_str(&apply_command_json(
                &state_json(&state),
                &result["inverse"].to_string(),
            )).unwrap();
            let restored: TimelineState = serde_json::from_value(undone["timeline"].clone()).unwrap();
            prop_assert_eq!(restored.clips, before.clips);
            let _ = index;
        }

        for time in trims {
            let command = json!({
                "v": 1,
                "type": "TrimClip",
                "clipId": state.clips[0].id,
                "edge": "end",
                "time": time,
                "sourceDuration": source
            });
            let result: serde_json::Value =
                serde_json::from_str(&apply_command_json(&state_json(&state), &command.to_string())).unwrap();
            prop_assert_eq!(result["ok"].as_bool(), Some(true));
            state = serde_json::from_value(result["timeline"].clone()).unwrap();
            if state.clips.is_empty() {
                break;
            }
            assert_invariants(&state, source);
        }

        for (offset, playhead) in splits.into_iter().enumerate() {
            if state.clips.is_empty() {
                break;
            }
            let clip_id = state.clips[0].id.clone();
            let command = json!({
                "v": 1,
                "type": "SplitClip",
                "clipId": clip_id,
                "playhead": playhead,
                "newClipId": format!("clip_{}", offset + 2)
            });
            let result: serde_json::Value =
                serde_json::from_str(&apply_command_json(&state_json(&state), &command.to_string())).unwrap();
            if result["ok"] == true {
                state = serde_json::from_value(result["timeline"].clone()).unwrap();
                assert_invariants(&state, source);
            }
        }
    }
}

#[test]
fn malformed_snapshots_do_not_panic() {
    let samples = [
        "",
        "null",
        "[]",
        "{",
        "{\"version\":1}",
        "{\"version\":1,\"projectName\":1,\"width\":-4,\"height\":0,\"assets\":{},\"clips\":null,\"tracks\":[]}",
        "{\"version\":\"1\",\"projectName\":\"x\",\"width\":1280,\"height\":720,\"assets\":[],\"clips\":[],\"tracks\":[]}",
    ];
    for sample in samples {
        let result = parse_snapshot_json(sample);
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["ok"], false);
    }
}
