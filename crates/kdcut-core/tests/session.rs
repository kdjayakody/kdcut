use kdcut_core::session::{apply_change_set, EngineSession};
use serde_json::json;

fn sample_state() -> String {
    json!({
        "clips": [{
            "id": "clip_1",
            "trackId": "track_video",
            "assetId": "asset_v1",
            "kind": "video",
            "name": "clip.mp4",
            "start": 0.0,
            "duration": 5.0,
            "trimIn": 0.0,
            "trimOut": 5.0,
            "volume": 1.0,
            "opacity": 1.0
        }],
        "tracks": [{ "id": "track_video", "kind": "video", "name": "V1" }],
        "markers": [],
        "playhead": 2.0
    })
    .to_string()
}

#[test]
fn session_returns_incremental_changes() {
    let mut session = EngineSession::load(&sample_state()).unwrap();
    let result: serde_json::Value = serde_json::from_str(&session.apply(
        &json!({ "v": 1, "type": "MoveClip", "clipId": "clip_1", "start": 1.25 }).to_string(),
    ))
    .unwrap();
    assert_eq!(result["ok"], true);
    assert_eq!(result["transferredFullTimeline"], false);
    assert_eq!(
        result["changes"]["updatedClips"].as_array().unwrap().len(),
        1
    );
}

#[test]
fn failed_batch_leaves_revision_unchanged() {
    let mut session = EngineSession::load(&sample_state()).unwrap();
    let result: serde_json::Value = serde_json::from_str(&session.apply_batch(
        &json!([
            { "v": 1, "type": "MoveClip", "clipId": "clip_1", "start": 1.0 },
            { "v": 1, "type": "SplitClip", "clipId": "missing", "playhead": 1.0, "newClipId": "clip_x" }
        ])
        .to_string(),
    ))
    .unwrap();
    assert_eq!(result["ok"], false);
    assert_eq!(session.revision(), 0);
}

#[test]
fn change_set_rebuilds_the_same_snapshot() {
    let mut session = EngineSession::load(&sample_state()).unwrap();
    let before: kdcut_core::model::TimelineState = serde_json::from_str(&sample_state()).unwrap();
    session.apply(
        &json!({ "v": 1, "type": "MoveClip", "clipId": "clip_1", "start": 1.5 }).to_string(),
    );
    let after: kdcut_core::model::TimelineState =
        serde_json::from_str(&session.snapshot_json()).unwrap();
    let changes = kdcut_core::session::diff_timeline(&before, &after, 1);
    let rebuilt = apply_change_set(&before, &changes);
    assert_eq!(rebuilt.clips[0].start, after.clips[0].start);
}
