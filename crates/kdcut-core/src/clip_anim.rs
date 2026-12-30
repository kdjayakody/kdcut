use serde_json::Value;

use crate::model::TimelineClip;
use crate::time::clamp;

#[derive(Clone, Debug, PartialEq)]
pub struct ClipAnimSample {
    pub opacity: f64,
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    pub rotation: f64,
}

fn extra_str<'a>(clip: &'a TimelineClip, key: &str) -> Option<&'a str> {
    clip.extra.get(key).and_then(Value::as_str)
}

fn extra_f64(clip: &TimelineClip, key: &str) -> Option<f64> {
    clip.extra.get(key).and_then(Value::as_f64)
}

fn ease_out(t: f64) -> f64 {
    1.0 - (1.0 - t) * (1.0 - t)
}

fn ease_in(t: f64) -> f64 {
    t * t
}

pub fn clamp_anim_duration(duration: f64, clip_duration: f64) -> f64 {
    let max = clip_duration.max(0.05);
    if !duration.is_finite() || duration <= 0.0 {
        0.5_f64.min(max)
    } else {
        clamp(duration, 0.05, max)
    }
}

pub fn evaluate_clip_animation(clip: &TimelineClip, playhead: f64) -> ClipAnimSample {
    let local = playhead - clip.start;
    let duration = clip.duration;
    let anim_dur = clamp_anim_duration(extra_f64(clip, "animDuration").unwrap_or(0.5), duration);
    let mut sample = ClipAnimSample {
        opacity: clip.opacity,
        x: clip.x.unwrap_or(0.5),
        y: clip.y.unwrap_or(0.5),
        scale: clip.scale.unwrap_or(1.0),
        rotation: clip.rotation.unwrap_or(0.0),
    };

    if let Some(preset) = extra_str(clip, "animIn") {
        if local < anim_dur {
            let p = ease_out(clamp(local / anim_dur, 0.0, 1.0));
            match preset {
                "fade-in" => sample.opacity *= p,
                "zoom-in" => sample.scale *= 0.4 + 0.6 * p,
                "slide-left" => sample.x -= (1.0 - p) * 0.25,
                "slide-right" => sample.x += (1.0 - p) * 0.25,
                "slide-up" => sample.y += (1.0 - p) * 0.25,
                "slide-down" => sample.y -= (1.0 - p) * 0.25,
                "spin-in" => sample.rotation += (1.0 - p) * -90.0,
                "bounce-in" => {
                    sample.scale *= if p < 0.7 {
                        0.5 + p
                    } else {
                        1.08 - (p - 0.7) * 0.266
                    }
                }
                _ => {}
            }
        }
    }

    if let Some(preset) = extra_str(clip, "animOut") {
        if local > duration - anim_dur {
            let p = ease_in(clamp((local - (duration - anim_dur)) / anim_dur, 0.0, 1.0));
            match preset {
                "fade-out" => sample.opacity *= 1.0 - p,
                "zoom-out" => sample.scale *= 1.0 - 0.6 * p,
                "slide-left-out" => sample.x -= p * 0.25,
                "slide-right-out" => sample.x += p * 0.25,
                "slide-up-out" => sample.y -= p * 0.25,
                "slide-down-out" => sample.y += p * 0.25,
                "spin-out" => sample.rotation += p * 90.0,
                "bounce-out" => sample.scale *= 1.0 - 0.5 * p,
                _ => {}
            }
        }
    }

    match extra_str(clip, "animCombo") {
        Some("pulse") => sample.scale *= 1.0 + 0.06 * (local * std::f64::consts::PI * 2.0).sin(),
        Some("float") => sample.y += 0.02 * (local * std::f64::consts::PI * 2.0).sin(),
        Some("shake") => sample.x += 0.01 * (local * std::f64::consts::PI * 10.0).sin(),
        Some("sway") => sample.rotation += 4.0 * (local * std::f64::consts::PI * 2.0).sin(),
        _ => {}
    }

    sample
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ClipKind;

    fn clip() -> TimelineClip {
        TimelineClip {
            id: "c1".into(),
            track_id: "track_video".into(),
            asset_id: Some("a".into()),
            kind: ClipKind::Video,
            name: "clip".into(),
            start: 0.0,
            duration: 2.0,
            trim_in: 0.0,
            trim_out: 2.0,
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
            x: Some(0.5),
            y: Some(0.5),
            scale: Some(1.0),
            rotation: Some(0.0),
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
            extra: Default::default(),
        }
    }

    #[test]
    fn fade_in_starts_transparent_and_ends_opaque() {
        let mut clip = clip();
        clip.extra
            .insert("animIn".into(), Value::String("fade-in".into()));
        clip.extra.insert("animDuration".into(), Value::from(0.5));
        let start = evaluate_clip_animation(&clip, 0.0);
        let mid = evaluate_clip_animation(&clip, 0.5);
        assert!(start.opacity < 0.05);
        assert!((mid.opacity - 1.0).abs() < 1e-9);
    }

    #[test]
    fn duration_is_clamped_to_clip_length() {
        assert!((clamp_anim_duration(4.0, 1.0) - 1.0).abs() < 1e-9);
        assert!((clamp_anim_duration(0.01, 2.0) - 0.05).abs() < 1e-9);
    }
}
