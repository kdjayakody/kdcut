use serde_json::{json, Map, Value};

use crate::model::TimelineClip;
use crate::time::clamp;

const PROPS: [&str; 6] = ["opacity", "x", "y", "scale", "rotation", "volume"];

fn prop_range(prop: &str) -> (f64, f64) {
    match prop {
        "opacity" => (0.0, 1.0),
        "x" | "y" => (-1.0, 2.0),
        "scale" => (0.05, 8.0),
        "rotation" => (-3600.0, 3600.0),
        "volume" => (0.0, 4.0),
        _ => (f64::NEG_INFINITY, f64::INFINITY),
    }
}

fn easing_of(value: Option<&Value>) -> &'static str {
    match value.and_then(Value::as_str) {
        Some("easeIn") => "easeIn",
        Some("easeOut") => "easeOut",
        Some("easeInOut") => "easeInOut",
        Some("hold") => "hold",
        Some("bezier") => "bezier",
        _ => "linear",
    }
}

fn ease(t: f64, easing: &str) -> f64 {
    let x = clamp(t, 0.0, 1.0);
    match easing {
        "hold" => 0.0,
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

fn frames_of(value: &Value, prop: &str) -> Vec<(f64, f64, String)> {
    let Some(list) = value.get(prop).and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut frames = Vec::new();
    for item in list {
        let Some(time) = item.get("time").and_then(Value::as_f64) else {
            continue;
        };
        let Some(raw) = item.get("value").and_then(Value::as_f64) else {
            continue;
        };
        if !time.is_finite() || !raw.is_finite() {
            continue;
        }
        let (min, max) = prop_range(prop);
        frames.push((
            time,
            clamp(raw, min, max),
            easing_of(item.get("easing")).to_string(),
        ));
    }
    frames.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    frames
}

fn to_value(frames: &[(f64, f64, String)]) -> Value {
    Value::Array(
        frames
            .iter()
            .map(|(time, value, easing)| json!({ "time": time, "value": value, "easing": easing }))
            .collect(),
    )
}

pub fn sanitize_keyframes(value: &Value, duration: f64) -> Option<Value> {
    let max_time = if duration.is_finite() && duration > 0.0 {
        duration
    } else {
        0.0
    };
    let mut out = Map::new();
    for prop in PROPS {
        let mut frames = frames_of(value, prop);
        for frame in &mut frames {
            frame.0 = clamp(frame.0, 0.0, max_time);
        }
        let mut unique: Vec<(f64, f64, String)> = Vec::new();
        for frame in frames {
            if let Some(last) = unique.last() {
                if (last.0 - frame.0).abs() < 1e-6 {
                    unique.pop();
                }
            }
            unique.push(frame);
        }
        if !unique.is_empty() {
            out.insert(prop.to_string(), to_value(&unique));
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Object(out))
    }
}

fn base_value(clip: &TimelineClip, prop: &str) -> f64 {
    match prop {
        "opacity" => clip.opacity,
        "volume" => clip.volume,
        "x" => clip.x.unwrap_or(0.5),
        "y" => clip
            .y
            .unwrap_or(if clip.kind == crate::model::ClipKind::Text {
                0.82
            } else {
                0.5
            }),
        "scale" => clip.scale.unwrap_or(1.0),
        "rotation" => clip.rotation.unwrap_or(0.0),
        _ => 0.0,
    }
}

pub fn evaluate_frames(frames: &[(f64, f64, String)], local_time: f64, fallback: f64) -> f64 {
    if frames.is_empty() {
        return fallback;
    }
    if local_time <= frames[0].0 {
        return frames[0].1;
    }
    let last = frames.last().unwrap();
    if local_time >= last.0 {
        return last.1;
    }
    for pair in frames.windows(2) {
        let a = &pair[0];
        let b = &pair[1];
        if local_time < a.0 || local_time > b.0 {
            continue;
        }
        let span = b.0 - a.0;
        if span <= 1e-9 {
            return b.1;
        }
        let t = ease((local_time - a.0) / span, &a.2);
        return a.1 + (b.1 - a.1) * t;
    }
    fallback
}

fn upsert(
    mut frames: Vec<(f64, f64, String)>,
    time: f64,
    value: f64,
    easing: String,
) -> Vec<(f64, f64, String)> {
    frames.retain(|frame| (frame.0 - time).abs() >= 1e-6);
    frames.push((time, value, easing));
    frames.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    frames
}

pub fn split_keyframes(clip: &TimelineClip, offset: f64) -> (Option<Value>, Option<Value>) {
    let Some(value) = clip.keyframes.as_ref() else {
        return (None, None);
    };
    let left_duration = offset;
    let right_duration = clip.duration - offset;
    let mut left = Map::new();
    let mut right = Map::new();
    for prop in PROPS {
        let frames = frames_of(value, prop);
        if frames.is_empty() {
            continue;
        }
        let evaluated = evaluate_frames(&frames, offset, base_value(clip, prop));
        let easing = frames
            .iter()
            .find(|frame| frame.0 >= offset)
            .map(|frame| frame.2.clone())
            .unwrap_or_else(|| frames.last().unwrap().2.clone());
        let left_frames = upsert(
            frames
                .iter()
                .filter(|frame| frame.0 < offset - 1e-9)
                .cloned()
                .collect(),
            left_duration,
            evaluated,
            easing.clone(),
        );
        let right_frames = upsert(
            frames
                .iter()
                .filter(|frame| frame.0 > offset + 1e-9)
                .map(|frame| (frame.0 - offset, frame.1, frame.2.clone()))
                .collect(),
            0.0,
            evaluated,
            easing,
        );
        if let Some(clean) =
            sanitize_keyframes(&json!({ prop: to_value(&left_frames) }), left_duration)
        {
            if let Some(item) = clean.get(prop) {
                left.insert(prop.to_string(), item.clone());
            }
        }
        if let Some(clean) =
            sanitize_keyframes(&json!({ prop: to_value(&right_frames) }), right_duration)
        {
            if let Some(item) = clean.get(prop) {
                right.insert(prop.to_string(), item.clone());
            }
        }
    }
    (
        if left.is_empty() {
            None
        } else {
            Some(Value::Object(left))
        },
        if right.is_empty() {
            None
        } else {
            Some(Value::Object(right))
        },
    )
}

pub fn trim_keyframes(
    clip: &TimelineClip,
    edge: &str,
    delta: f64,
    next_duration: f64,
) -> Option<Value> {
    let value = clip.keyframes.as_ref()?;
    let mut out = Map::new();
    for prop in PROPS {
        let frames = frames_of(value, prop);
        if frames.is_empty() {
            continue;
        }
        let next = if edge == "start" {
            let evaluated = evaluate_frames(&frames, delta, base_value(clip, prop));
            let shifted = frames
                .iter()
                .filter(|frame| frame.0 >= delta - 1e-9)
                .map(|frame| ((frame.0 - delta).max(0.0), frame.1, frame.2.clone()))
                .collect();
            upsert(shifted, 0.0, evaluated, frames[0].2.clone())
        } else {
            let evaluated = evaluate_frames(&frames, next_duration, base_value(clip, prop));
            let kept = frames
                .iter()
                .filter(|frame| frame.0 <= next_duration + 1e-9)
                .cloned()
                .collect();
            upsert(
                kept,
                next_duration,
                evaluated,
                frames.last().unwrap().2.clone(),
            )
        };
        if let Some(clean) = sanitize_keyframes(&json!({ prop: to_value(&next) }), next_duration) {
            if let Some(item) = clean.get(prop) {
                out.insert(prop.to_string(), item.clone());
            }
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(Value::Object(out))
    }
}
