/// Mix two PCM buffers. Compiled with SIMD when the wasm32 simd128 feature is on.
pub fn mix_pcm(left: &[f32], right: &[f32], gain_l: f32, gain_r: f32) -> Vec<f32> {
    let len = left.len().min(right.len());
    let mut out = vec![0.0; len];
    mix_pcm_into(left, right, gain_l, gain_r, &mut out);
    out
}

pub fn mix_pcm_into(left: &[f32], right: &[f32], gain_l: f32, gain_r: f32, out: &mut [f32]) {
    let len = left.len().min(right.len()).min(out.len());
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        mix_pcm_simd(left, right, gain_l, gain_r, out, len);
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        mix_pcm_scalar(left, right, gain_l, gain_r, out, len);
    }
}

fn mix_pcm_scalar(
    left: &[f32],
    right: &[f32],
    gain_l: f32,
    gain_r: f32,
    out: &mut [f32],
    len: usize,
) {
    for i in 0..len {
        out[i] = left[i] * gain_l + right[i] * gain_r;
    }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
fn mix_pcm_simd(
    left: &[f32],
    right: &[f32],
    gain_l: f32,
    gain_r: f32,
    out: &mut [f32],
    len: usize,
) {
    use core::arch::wasm32::*;
    let gain_l_v = f32x4_splat(gain_l);
    let gain_r_v = f32x4_splat(gain_r);
    let mut i = 0;
    while i + 4 <= len {
        unsafe {
            let a = v128_load(left.as_ptr().add(i) as *const v128);
            let b = v128_load(right.as_ptr().add(i) as *const v128);
            let mixed = f32x4_add(f32x4_mul(a, gain_l_v), f32x4_mul(b, gain_r_v));
            v128_store(out.as_mut_ptr().add(i) as *mut v128, mixed);
        }
        i += 4;
    }
    mix_pcm_scalar(
        &left[i..],
        &right[i..],
        gain_l,
        gain_r,
        &mut out[i..],
        len - i,
    );
}

pub fn yuv_to_rgb(y: u8, u: u8, v: u8) -> (u8, u8, u8) {
    let y = y as f32;
    let u = u as f32;
    let v = v as f32;
    let r = y + 1.402 * (v - 128.0);
    let g = y - 0.344136 * (u - 128.0) - 0.714136 * (v - 128.0);
    let b = y + 1.772 * (u - 128.0);
    (
        r.clamp(0.0, 255.0).round() as u8,
        g.clamp(0.0, 255.0).round() as u8,
        b.clamp(0.0, 255.0).round() as u8,
    )
}

pub fn simd_enabled() -> bool {
    cfg!(all(target_arch = "wasm32", target_feature = "simd128"))
}
