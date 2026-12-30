use serde_json::Value;

use crate::model::TimelineClip;
use crate::ops::clip_speed;
use crate::time::clamp;

pub const SPEED_RAMP_STEP: f64 = 0.001;

#[derive(Clone, Debug)]
pub struct SpeedPoint {
    pub source_time: f64,
    pub speed: f64,
    pub easing: String,
}

fn ease(t: f64, easing: &str) -> f64 {
    let x = clamp(t, 0.0, 1.0);
    match easing {
        "easeIn" => x * x,
        "easeOut" => 1.0 - (1.0 - x) * (1.0 - x),
        "easeInOut" => {
            if x < 0.5 {
                2.0 * x * x
            } else {
                1.0 - ((-2.0 * x + 2.0).powi(2)) / 2.0
            }
        }
        _ => x,
    }
}

pub fn sanitize_speed_curve(value: Option<&Value>, span: f64) -> Option<Vec<SpeedPoint>> {
    let list = value?.as_array()?;
    let max_time = if span.is_finite() && span > 0.0 {
        span
    } else {
        0.0
    };
    let mut points = Vec::new();
    for item in list {
        let Some(source_time) = item.get("sourceTime").and_then(Value::as_f64) else {
            continue;
        };
        let Some(speed) = item.get("speed").and_then(Value::as_f64) else {
            continue;
        };
        if !source_time.is_finite() || !speed.is_finite() {
            continue;
        }
        let easing = match item.get("easing").and_then(Value::as_str) {
            Some("easeIn") => "easeIn",
            Some("easeOut") => "easeOut",
            Some("easeInOut") => "easeInOut",
            _ => "linear",
        };
        points.push(SpeedPoint {
            source_time: clamp(source_time, 0.0, max_time),
            speed: clamp(speed, 0.25, 4.0),
            easing: easing.to_string(),
        });
    }
    points.sort_by(|a, b| {
        a.source_time
            .partial_cmp(&b.source_time)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut unique: Vec<SpeedPoint> = Vec::new();
    for point in points {
        if let Some(last) = unique.last() {
            if (last.source_time - point.source_time).abs() < 1e-6 {
                unique.pop();
            }
        }
        unique.push(point);
    }
    if unique.len() >= 2 {
        Some(unique)
    } else {
        None
    }
}

pub fn curve_of(clip: &TimelineClip) -> Option<Vec<SpeedPoint>> {
    sanitize_speed_curve(
        clip.speed_curve.as_ref(),
        (clip.trim_out - clip.trim_in).max(0.0),
    )
}

pub fn has_speed_ramp(clip: &TimelineClip) -> bool {
    curve_of(clip).is_some()
}

pub fn speed_at_source_offset(curve: &[SpeedPoint], offset: f64, fallback: f64) -> f64 {
    if curve.is_empty() {
        return fallback;
    }
    if offset <= curve[0].source_time {
        return curve[0].speed;
    }
    let last = curve.last().unwrap();
    if offset >= last.source_time {
        return last.speed;
    }
    for pair in curve.windows(2) {
        let a = &pair[0];
        let b = &pair[1];
        if offset < a.source_time || offset > b.source_time {
            continue;
        }
        let span = b.source_time - a.source_time;
        if span <= 1e-9 {
            return b.speed;
        }
        let t = ease((offset - a.source_time) / span, &a.easing);
        return a.speed + (b.speed - a.speed) * t;
    }
    fallback
}

pub fn source_span(clip: &TimelineClip) -> f64 {
    (clip.trim_out - clip.trim_in).max(0.0)
}

pub fn timeline_duration_for_clip(clip: &TimelineClip) -> f64 {
    let span = source_span(clip);
    let Some(curve) = curve_of(clip) else {
        return span / clip_speed(clip);
    };
    let mut timeline = 0.0;
    let mut source = 0.0;
    while source < span - 1e-12 {
        let speed = speed_at_source_offset(&curve, source, clip_speed(clip)).max(0.25);
        let ds = SPEED_RAMP_STEP.min(span - source);
        timeline += ds / speed;
        source += ds;
    }
    timeline
}

pub fn source_offset_at_timeline(clip: &TimelineClip, local_time: f64) -> f64 {
    let span = source_span(clip);
    let local = local_time.max(0.0);
    let Some(curve) = curve_of(clip) else {
        return (local * clip_speed(clip)).min(span);
    };
    let mut timeline = 0.0;
    let mut source = 0.0;
    while source < span - 1e-12 {
        let speed = speed_at_source_offset(&curve, source, clip_speed(clip)).max(0.25);
        let ds = SPEED_RAMP_STEP.min(span - source);
        let dt = ds / speed;
        if timeline + dt >= local {
            let remain = local - timeline;
            return (source + remain * speed).min(span);
        }
        timeline += dt;
        source += ds;
    }
    span
}

pub fn split_trim_points(clip: &TimelineClip, offset: f64) -> (f64, f64) {
    let source = clip.trim_in + source_offset_at_timeline(clip, offset);
    (source, source)
}

pub fn curve_to_value(curve: &[SpeedPoint]) -> Value {
    Value::Array(
        curve
            .iter()
            .map(|point| {
                serde_json::json!({
                    "sourceTime": point.source_time,
                    "speed": point.speed,
                    "easing": point.easing,
                })
            })
            .collect(),
    )
}
