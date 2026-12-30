use kdcut_core::probe::probe_bytes;
use kdcut_core::simd::{mix_pcm, yuv_to_rgb};

#[test]
fn wav_probe_reads_sample_rate_and_channels() {
    let mut bytes = vec![0u8; 44];
    bytes[0..4].copy_from_slice(b"RIFF");
    bytes[8..12].copy_from_slice(b"WAVE");
    bytes[22..24].copy_from_slice(&2u16.to_le_bytes());
    bytes[24..28].copy_from_slice(&48000u32.to_le_bytes());
    bytes[34..36].copy_from_slice(&16u16.to_le_bytes());
    let probe = probe_bytes(&bytes);
    assert_eq!(probe.container, "wav");
    assert_eq!(probe.tracks[0].sample_rate, Some(48000));
    assert_eq!(probe.tracks[0].channel_count, Some(2));
}

#[test]
fn scalar_mix_and_yuv_match_expected_values() {
    let mixed = mix_pcm(&[0.5, -0.25], &[0.25, 0.25], 1.0, 0.5);
    assert!((mixed[0] - 0.625).abs() < 1e-6);
    assert_eq!(yuv_to_rgb(128, 128, 128), (128, 128, 128));
}
