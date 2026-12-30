use kdcut_core::{apply_command_json, parse_snapshot_json, query_json, PROTOCOL_VERSION};
use serde_json::{json, Value};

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

fn parse(raw: String) -> Value {
    serde_json::from_str(&raw).expect("engine JSON")
}

#[test]
fn protocol_version_is_one() {
    assert_eq!(PROTOCOL_VERSION, 1);
}

#[test]
fn split_command_round_trips_and_returns_an_inverse() {
    let command = json!({
        "v": 1,
        "type": "SplitClip",
        "clipId": "clip_1",
        "playhead": 2.0,
        "newClipId": "clip_2"
    });
    let encoded = serde_json::to_string(&command).unwrap();
    let decoded: Value = serde_json::from_str(&encoded).unwrap();
    assert_eq!(decoded["type"], "SplitClip");

    let result = parse(apply_command_json(&sample_state(), &encoded));
    assert_eq!(result["ok"], true);
    assert_eq!(result["timeline"]["clips"].as_array().unwrap().len(), 2);
    assert_eq!(result["inverse"]["type"], "ReplaceTimeline");

    let restored = parse(apply_command_json(
        &result["timeline"].to_string(),
        &result["inverse"].to_string(),
    ));
    assert_eq!(restored["ok"], true);
    assert_eq!(restored["timeline"]["clips"].as_array().unwrap().len(), 1);
    assert_eq!(restored["timeline"]["clips"][0]["id"], "clip_1");
}

#[test]
fn version_mismatch_is_reported() {
    let result = parse(apply_command_json(
        &sample_state(),
        &json!({ "v": 99, "type": "DeleteClips", "ids": ["clip_1"] }).to_string(),
    ));
    assert_eq!(result["ok"], false);
    assert!(result["error"]
        .as_str()
        .unwrap()
        .contains("Unsupported engine protocol version 99"));
}

#[test]
fn queries_return_duration_and_clip_at_time() {
    let duration = parse(query_json(
        &sample_state(),
        &json!({ "v": 1, "type": "Duration" }).to_string(),
    ));
    assert_eq!(duration["duration"], 5.0);

    let hit = parse(query_json(
        &sample_state(),
        &json!({ "v": 1, "type": "ClipAtTime", "time": 1.5 }).to_string(),
    ));
    assert_eq!(hit["clip"]["id"], "clip_1");
}

#[test]
fn snapshot_v1_round_trips_and_malformed_input_fails_cleanly() {
    let snapshot = json!({
        "version": 1,
        "projectName": "Untitled project",
        "width": 1280,
        "height": 720,
        "assets": [],
        "clips": [],
        "tracks": [{ "id": "track_video", "kind": "video", "name": "V1" }],
        "markers": []
    });
    let parsed = parse(parse_snapshot_json(&snapshot.to_string()));
    assert_eq!(parsed["ok"], true);
    assert_eq!(parsed["snapshot"]["projectName"], "Untitled project");

    let bad_version = parse(parse_snapshot_json(&json!({ "version": 2 }).to_string()));
    assert_eq!(bad_version["ok"], false);

    let garbage = parse(parse_snapshot_json("{not json"));
    assert_eq!(garbage["ok"], false);
}
