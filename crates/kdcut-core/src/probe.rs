use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeTrack {
    pub kind: String,
    pub codec: String,
    pub duration_sec: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame_rate: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_count: Option<u16>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeSample {
    pub timestamp_us: i64,
    pub duration_us: i64,
    pub key_frame: bool,
    pub offset: u64,
    pub size: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub container: String,
    pub duration_sec: f64,
    pub rotation: i32,
    pub tracks: Vec<ProbeTrack>,
    pub video_samples: Vec<ProbeSample>,
    pub audio_samples: Vec<ProbeSample>,
}

fn read_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .map(|slice| u32::from_be_bytes(slice.try_into().unwrap()))
}

fn fourcc(bytes: &[u8], offset: usize) -> Option<&str> {
    std::str::from_utf8(bytes.get(offset..offset + 4)?).ok()
}

fn find_box(bytes: &[u8], start: usize, end: usize, kind: &str) -> Option<(usize, usize, usize)> {
    let mut offset = start;
    while offset + 8 <= end {
        let size = read_u32(bytes, offset)? as usize;
        let name = fourcc(bytes, offset + 4)?;
        let header = if size == 1 { 16 } else { 8 };
        let box_size = if size == 1 {
            let high = read_u32(bytes, offset + 8)? as u64;
            let low = read_u32(bytes, offset + 12)? as u64;
            ((high << 32) | low) as usize
        } else if size == 0 {
            end - offset
        } else {
            size
        };
        if box_size < header || offset + box_size > end {
            break;
        }
        if name == kind {
            return Some((offset, header, offset + box_size));
        }
        offset += box_size;
    }
    None
}

fn rotation_from_tkhd(bytes: &[u8]) -> i32 {
    let Some((start, _, _)) = find_box(bytes, 0, bytes.len(), "moov")
        .and_then(|(moov, header, end)| find_box(bytes, moov + header, end, "trak"))
        .and_then(|(trak, header, end)| find_box(bytes, trak + header, end, "tkhd"))
    else {
        return 0;
    };
    let version = *bytes.get(start + 8).unwrap_or(&0);
    let matrix_at = start + 8 + if version == 1 { 52 } else { 40 };
    let Some(a) = bytes.get(matrix_at..matrix_at + 4) else {
        return 0;
    };
    let Some(b) = bytes.get(matrix_at + 4..matrix_at + 8) else {
        return 0;
    };
    let a = i32::from_be_bytes(a.try_into().unwrap()) as f64 / 65536.0;
    let b = i32::from_be_bytes(b.try_into().unwrap()) as f64 / 65536.0;
    if a.abs() < 0.1 && b > 0.9 {
        90
    } else if a.abs() < 0.1 && b < -0.9 {
        270
    } else if a < -0.9 {
        180
    } else {
        0
    }
}

fn probe_mp4(bytes: &[u8]) -> ProbeResult {
    let mut duration_sec = 0.0;
    let mut width = None;
    let mut height = None;
    let mut codec = "avc1".to_string();
    if let Some((moov, header, end)) = find_box(bytes, 0, bytes.len(), "moov") {
        if let Some((mvhd, mvhd_header, _)) = find_box(bytes, moov + header, end, "mvhd") {
            let version = *bytes.get(mvhd + mvhd_header).unwrap_or(&0);
            let timescale_at = mvhd + mvhd_header + if version == 1 { 20 } else { 12 };
            let duration_at = timescale_at + 4;
            if let (Some(timescale), Some(duration)) = (
                read_u32(bytes, timescale_at),
                if version == 1 {
                    None
                } else {
                    read_u32(bytes, duration_at)
                },
            ) {
                if timescale > 0 {
                    duration_sec = duration as f64 / timescale as f64;
                }
            }
        }
        if let Some((trak, trak_header, trak_end)) = find_box(bytes, moov + header, end, "trak") {
            if let Some((tkhd, tkhd_header, _)) =
                find_box(bytes, trak + trak_header, trak_end, "tkhd")
            {
                let version = *bytes.get(tkhd + tkhd_header).unwrap_or(&0);
                let size_at = tkhd + tkhd_header + if version == 1 { 88 } else { 76 };
                width = read_u32(bytes, size_at).map(|value| value >> 16);
                height = read_u32(bytes, size_at + 4).map(|value| value >> 16);
            }
            if find_path_contains(bytes, trak + trak_header, trak_end, b"hvc1")
                || find_path_contains(bytes, trak + trak_header, trak_end, b"hev1")
            {
                codec = "hvc1".to_string();
            }
        }
    }
    let rotation = rotation_from_tkhd(bytes);
    ProbeResult {
        container: "mp4".to_string(),
        duration_sec,
        rotation,
        tracks: vec![ProbeTrack {
            kind: "video".to_string(),
            codec,
            duration_sec,
            width,
            height,
            frame_rate: None,
            rotation: Some(rotation),
            sample_rate: None,
            channel_count: None,
        }],
        video_samples: Vec::new(),
        audio_samples: Vec::new(),
    }
}

fn find_path_contains(bytes: &[u8], start: usize, end: usize, needle: &[u8]) -> bool {
    bytes
        .get(start..end)
        .map(|slice| slice.windows(needle.len()).any(|window| window == needle))
        .unwrap_or(false)
}

fn probe_webm(bytes: &[u8]) -> ProbeResult {
    let looks_webm = bytes.len() >= 4
        && bytes[0] == 0x1a
        && bytes[1] == 0x45
        && bytes[2] == 0xdf
        && bytes[3] == 0xa3;
    ProbeResult {
        container: if looks_webm { "webm" } else { "unknown" }.to_string(),
        duration_sec: 0.0,
        rotation: 0,
        tracks: vec![ProbeTrack {
            kind: "video".to_string(),
            codec: "vp09".to_string(),
            duration_sec: 0.0,
            width: None,
            height: None,
            frame_rate: None,
            rotation: Some(0),
            sample_rate: None,
            channel_count: None,
        }],
        video_samples: Vec::new(),
        audio_samples: Vec::new(),
    }
}

fn probe_wav(bytes: &[u8]) -> Option<ProbeResult> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" {
        return None;
    }
    let channels = u16::from_le_bytes(bytes[22..24].try_into().ok()?);
    let sample_rate = u32::from_le_bytes(bytes[24..28].try_into().ok()?);
    let bits = u16::from_le_bytes(bytes[34..36].try_into().ok()?);
    let data_size = bytes.len().saturating_sub(44) as f64;
    let duration_sec = if sample_rate > 0 && channels > 0 && bits > 0 {
        data_size / (sample_rate as f64 * channels as f64 * (bits as f64 / 8.0))
    } else {
        0.0
    };
    Some(ProbeResult {
        container: "wav".to_string(),
        duration_sec,
        rotation: 0,
        tracks: vec![ProbeTrack {
            kind: "audio".to_string(),
            codec: "pcm".to_string(),
            duration_sec,
            width: None,
            height: None,
            frame_rate: None,
            rotation: None,
            sample_rate: Some(sample_rate),
            channel_count: Some(channels),
        }],
        video_samples: Vec::new(),
        audio_samples: Vec::new(),
    })
}

pub fn probe_bytes(bytes: &[u8]) -> ProbeResult {
    if let Some(wav) = probe_wav(bytes) {
        return wav;
    }
    if bytes.len() >= 8 && &bytes[4..8] == b"ftyp" {
        return probe_mp4(bytes);
    }
    if bytes.len() >= 4 && bytes[0] == 0x1a && bytes[1] == 0x45 {
        return probe_webm(bytes);
    }
    ProbeResult {
        container: "unknown".to_string(),
        duration_sec: 0.0,
        rotation: 0,
        tracks: Vec::new(),
        video_samples: Vec::new(),
        audio_samples: Vec::new(),
    }
}

pub fn samples_in_range(samples: &[ProbeSample], start_us: i64, end_us: i64) -> Vec<ProbeSample> {
    samples
        .iter()
        .filter(|sample| {
            sample.timestamp_us + sample.duration_us > start_us && sample.timestamp_us < end_us
        })
        .cloned()
        .collect()
}
