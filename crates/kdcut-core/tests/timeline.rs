use kdcut_core::model::{ClipKind, TimelineClip, TimelineState, Track, TrackKind};
use kdcut_core::ops::{delete_clips, move_clips, split_clip, trim_clip, update_clip, ClipPatch};
use kdcut_core::ops_ext::insert_clip;
use kdcut_core::MIN_CLIP_DURATION;

fn video_clip() -> TimelineClip {
    TimelineClip {
        id: "clip_1".into(),
        track_id: "track_video".into(),
        asset_id: Some("asset_v1".into()),
        kind: ClipKind::Video,
        name: "clip.mp4".into(),
        start: 0.0,
        duration: 5.0,
        trim_in: 0.0,
        trim_out: 5.0,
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

fn state_with(clip: TimelineClip) -> TimelineState {
    TimelineState {
        clips: vec![clip],
        tracks: vec![],
        markers: vec![],
        transitions: vec![],
        playhead: 0.0,
        frame_rate: None,
        in_point: None,
        out_point: None,
    }
}

#[test]
fn trim_start_respects_source_and_minimum_duration() {
    let next = trim_clip(&state_with(video_clip()), "clip_1", "start", 1.5, Some(5.0)).unwrap();
    let clip = &next.clips[0];
    assert!((clip.start - 1.5).abs() < 1e-9);
    assert!((clip.trim_in - 1.5).abs() < 1e-9);
    assert!((clip.duration - 3.5).abs() < 1e-9);

    let clamped = trim_clip(&state_with(video_clip()), "clip_1", "start", 9.0, Some(5.0)).unwrap();
    assert!((clamped.clips[0].duration - MIN_CLIP_DURATION).abs() < 1e-9);
}

#[test]
fn trim_end_cannot_pass_the_source_duration() {
    let next = trim_clip(&state_with(video_clip()), "clip_1", "end", 9.0, Some(5.0)).unwrap();
    assert!((next.clips[0].duration - 5.0).abs() < 1e-9);
    assert!((next.clips[0].trim_out - 5.0).abs() < 1e-9);
}

#[test]
fn move_and_delete_update_clip_starts() {
    let moved = move_clips(&state_with(video_clip()), &[("clip_1".into(), 1.25)]);
    assert!((moved.clips[0].start - 1.25).abs() < 1e-9);
    let mut at_end = moved.clone();
    at_end.playhead = 6.25;
    let deleted = delete_clips(&at_end, &["clip_1".into()]);
    assert!(deleted.clips.is_empty());
    assert_eq!(deleted.playhead, 1.0);
}

#[test]
fn update_clip_clamps_trim_in_past_eof() {
    let patch = ClipPatch {
        trim_in: Some(20.0),
        ..ClipPatch::default()
    };
    let next = update_clip(&state_with(video_clip()), "clip_1", &patch, Some(5.0));
    assert!((next.clips[0].trim_in - (5.0 - MIN_CLIP_DURATION)).abs() < 1e-9);
    assert!((next.clips[0].duration - MIN_CLIP_DURATION).abs() < 1e-9);
}

#[test]
fn split_accepts_minimum_boundaries() {
    let state = state_with(video_clip());
    assert!(split_clip(&state, "clip_1", 0.1, "clip_r").is_ok());
    assert!(split_clip(&state, "clip_1", 4.9, "clip_r").is_ok());
    assert!(split_clip(&state, "clip_1", 0.09, "clip_r").is_err());
}

#[test]
fn insert_splits_a_spanning_clip_and_pushes_the_right_half() {
    let mut incoming = video_clip();
    incoming.id = "freeze".into();
    incoming.start = 2.0;
    incoming.duration = 1.0;
    incoming.trim_in = 0.0;
    incoming.trim_out = 1.0;
    incoming.kind = ClipKind::Image;
    incoming.asset_id = Some("still".into());

    let state = TimelineState {
        clips: vec![video_clip()],
        tracks: vec![Track {
            id: "track_video".into(),
            kind: TrackKind::Video,
            name: "V1".into(),
            muted: None,
            solo: None,
            locked: None,
            hidden: None,
            eq: None,
            compressor: None,
            gain: None,
            pan: None,
            role: None,
            duck: None,
        }],
        markers: vec![],
        transitions: vec![],
        playhead: 2.0,
        frame_rate: None,
        in_point: None,
        out_point: None,
    };

    let next = insert_clip(&state, incoming, &["clip_r".into()]).unwrap();
    let left = next.clips.iter().find(|clip| clip.id == "clip_1").unwrap();
    let right = next.clips.iter().find(|clip| clip.id == "clip_r").unwrap();
    let freeze = next.clips.iter().find(|clip| clip.id == "freeze").unwrap();
    assert!((left.duration - 2.0).abs() < 1e-9);
    assert!((freeze.start - 2.0).abs() < 1e-9);
    assert!((right.start - 3.0).abs() < 1e-9);
    assert!((right.trim_in - 2.0).abs() < 1e-9);
}
