pub const MIN_CLIP_DURATION: f64 = 0.1;

pub fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.max(min).min(max)
}

pub fn snap_time(seconds: f64, step: f64) -> f64 {
    let step = if step == 0.0 { 0.01 } else { step };
    (seconds / step).round() * step
}

pub fn finite_or(value: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value
    } else {
        fallback
    }
}
