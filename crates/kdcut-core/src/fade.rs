use crate::model::{ClipKind, TimelineClip};
use crate::time::clamp;

pub fn supports_visual_fade(kind: ClipKind) -> bool {
    matches!(
        kind,
        ClipKind::Video | ClipKind::Audio | ClipKind::Image | ClipKind::Text | ClipKind::Generated
    )
}

pub fn clamp_fade_duration(value: Option<f64>, max: f64) -> f64 {
    let safe_max = if max.is_finite() && max > 0.0 {
        max
    } else {
        0.0
    };
    let safe_value = match value {
        Some(v) if v.is_finite() => v,
        _ => 0.0,
    };
    clamp(safe_value, 0.0, safe_max)
}

pub fn clamp_fades(fade_in: Option<f64>, fade_out: Option<f64>, duration: f64) -> (f64, f64) {
    let safe_duration = if duration.is_finite() && duration > 0.0 {
        duration
    } else {
        0.0
    };
    let mut next_in = clamp_fade_duration(fade_in, safe_duration);
    let mut next_out = clamp_fade_duration(fade_out, safe_duration);
    let sum = next_in + next_out;
    if sum > safe_duration && sum > 0.0 {
        let scale = safe_duration / sum;
        next_in *= scale;
        next_out *= scale;
    }
    (next_in, next_out)
}

fn ramp(range: Option<[f64; 2]>, fraction: f64) -> f64 {
    match range {
        Some([start, end]) if start.is_finite() && end.is_finite() => {
            start + (end - start) * fraction
        }
        _ => fraction,
    }
}

pub fn slice_fades(
    clip: &TimelineClip,
    from: f64,
    to: f64,
) -> (f64, Option<[f64; 2]>, f64, Option<[f64; 2]>) {
    let (fade_in, fade_out) = clamp_fades(clip.fade_in, clip.fade_out, clip.duration);

    let slice = |length: f64, range: Option<[f64; 2]>, start: f64, end: f64| {
        let time = (end.min(length) - start).max(0.0);
        let levels = if time > 0.0 && length > 0.0 {
            Some([
                ramp(range, start / length),
                ramp(range, (start + time) / length),
            ])
        } else {
            None
        };
        (time, levels)
    };

    let entry = slice(fade_in, clip.fade_in_range, from, to);
    let exit = slice(
        fade_out,
        clip.fade_out_range,
        clip.duration - to,
        clip.duration - from,
    );
    (entry.0, entry.1, exit.0, exit.1)
}
