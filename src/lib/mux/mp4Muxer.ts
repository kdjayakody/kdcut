export interface Mp4VideoSample {
  data: Uint8Array
  timestampUs: number
  durationUs: number
  keyFrame: boolean
}

export interface Mp4AudioSample {
  data: Uint8Array
  timestampUs: number
  durationUs: number
}

export interface Mp4MuxerOptions {
  width: number
  height: number
  videoCodec?: string
  audioCodec?: string
  videoDescription?: Uint8Array
  audioDescription?: Uint8Array
  audioSampleRate?: number
  audioChannels?: number
  videoSamples: Mp4VideoSample[]
  audioSamples?: Mp4AudioSample[]
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value)
  return out
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2)
  new DataView(out.buffer).setUint16(0, value)
  return out
}

function box(type: string, payload: Uint8Array): Uint8Array {
  return concat([u32(payload.length + 8), new TextEncoder().encode(type), payload])
}

function fullBox(type: string, version: number, flags: number, payload: Uint8Array): Uint8Array {
  return box(type, concat([new Uint8Array([version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]), payload]))
}

function identityMatrix(): Uint8Array {
  const values = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000]
  return concat(values.map(u32))
}

function defaultAvcC(): Uint8Array {
  // Minimal baseline avcC placeholder; real exports pass the encoder description.
  return new Uint8Array([
    0x01, 0x42, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x00, 0x01, 0x00, 0x00,
  ])
}

function defaultAsc(): Uint8Array {
  // AAC-LC, 48 kHz, stereo: 0x11 0x90
  return new Uint8Array([0x11, 0x90])
}

function esds(description: Uint8Array): Uint8Array {
  const decoderSpecific = concat([new Uint8Array([0x05, description.length]), description])
  const decoderConfig = concat([
    new Uint8Array([0x04, 13 + decoderSpecific.length, 0x40, 0x15, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
    decoderSpecific,
  ])
  const sl = new Uint8Array([0x06, 0x01, 0x02])
  const es = concat([new Uint8Array([0x03, 3 + decoderConfig.length + sl.length, 0x00, 0x01, 0x00]), decoderConfig, sl])
  return fullBox('esds', 0, 0, es)
}

function stts(durations: number[]): Uint8Array {
  const entries: Array<{ count: number; delta: number }> = []
  for (const duration of durations) {
    const last = entries[entries.length - 1]
    if (last && last.delta === duration) last.count += 1
    else entries.push({ count: 1, delta: duration })
  }
  const payload = [u32(entries.length)]
  for (const entry of entries) payload.push(u32(entry.count), u32(entry.delta))
  return fullBox('stts', 0, 0, concat(payload))
}

function stsc(sampleCount: number): Uint8Array {
  return fullBox('stsc', 0, 0, concat([u32(1), u32(1), u32(sampleCount), u32(1)]))
}

function stsz(sizes: number[]): Uint8Array {
  return fullBox('stsz', 0, 0, concat([u32(0), u32(sizes.length), ...sizes.map(u32)]))
}

function stco(offset: number): Uint8Array {
  return fullBox('stco', 0, 0, concat([u32(1), u32(offset)]))
}

function stss(samples: Mp4VideoSample[]): Uint8Array {
  const keys = samples.map((sample, index) => sample.keyFrame ? index + 1 : 0).filter((value) => value > 0)
  return fullBox('stss', 0, 0, concat([u32(keys.length), ...keys.map(u32)]))
}

function videoSampleEntry(width: number, height: number, description: Uint8Array): Uint8Array {
  const avcC = box('avcC', description)
  const payload = concat([
    new Uint8Array(6),
    u16(1),
    u16(0),
    u16(0),
    new Uint8Array(12),
    u16(width),
    u16(height),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1),
    new Uint8Array(32),
    u16(0x0018),
    u16(0xffff),
    avcC,
  ])
  return box('avc1', payload)
}

function audioSampleEntry(sampleRate: number, channels: number, description: Uint8Array): Uint8Array {
  const payload = concat([
    new Uint8Array(6),
    u16(1),
    new Uint8Array(8),
    u16(channels),
    u16(16),
    u16(0),
    u16(0),
    u32(sampleRate << 16),
    esds(description),
  ])
  return box('mp4a', payload)
}

function mdia(handler: 'vide' | 'soun', timescale: number, duration: number, sampleEntry: Uint8Array, table: Uint8Array): Uint8Array {
  const mdhd = fullBox('mdhd', 0, 0, concat([
    u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0),
  ]))
  const hdlr = fullBox('hdlr', 0, 0, concat([
    u32(0),
    new TextEncoder().encode(handler),
    new Uint8Array(12),
    new TextEncoder().encode(handler === 'vide' ? 'VideoHandler\0' : 'SoundHandler\0'),
  ]))
  const minfHeader = handler === 'vide'
    ? fullBox('vmhd', 0, 1, new Uint8Array(8))
    : fullBox('smhd', 0, 0, new Uint8Array(4))
  const dinf = box('dinf', fullBox('dref', 0, 0, concat([u32(1), fullBox('url ', 0, 1, new Uint8Array())])))
  const stsd = fullBox('stsd', 0, 0, concat([u32(1), sampleEntry]))
  const stbl = box('stbl', concat([stsd, table]))
  const minf = box('minf', concat([minfHeader, dinf, stbl]))
  return box('mdia', concat([mdhd, hdlr, minf]))
}

function trak(id: number, width: number, height: number, duration: number, mdiaBox: Uint8Array): Uint8Array {
  const tkhd = fullBox('tkhd', 0, 7, concat([
    u32(0), u32(0), u32(id), u32(0), u32(duration),
    new Uint8Array(8),
    u16(0), u16(0), u16(handlerVolume(width)), u16(0),
    identityMatrix(),
    u32(width << 16),
    u32(height << 16),
  ]))
  return box('trak', concat([tkhd, mdiaBox]))
}

function handlerVolume(width: number): number {
  return width > 0 ? 0 : 0x0100
}

export function muxMp4(options: Mp4MuxerOptions): Blob {
  const videoTimescale = 1_000_000
  const audioTimescale = options.audioSampleRate ?? 48000
  const videoDurations = options.videoSamples.map((sample) => Math.max(1, Math.round(sample.durationUs)))
  const videoDuration = videoDurations.reduce((sum, value) => sum + value, 0)
  const movieTimescale = 1000
  const movieDuration = Math.round((videoDuration / videoTimescale) * movieTimescale)

  const videoTable = concat([
    stts(videoDurations),
    stsc(options.videoSamples.length),
    stsz(options.videoSamples.map((sample) => sample.data.length)),
    stco(0),
    stss(options.videoSamples),
  ])
  const videoTrak = trak(
    1,
    options.width,
    options.height,
    movieDuration,
    mdia('vide', videoTimescale, videoDuration, videoSampleEntry(options.width, options.height, options.videoDescription ?? defaultAvcC()), videoTable),
  )

  const audioSamples = options.audioSamples ?? []
  let audioTrak: Uint8Array | null = null
  let audioDuration = 0
  if (audioSamples.length > 0) {
    const audioDurations = audioSamples.map((sample) => {
      const samples = Math.max(1, Math.round((sample.durationUs / 1_000_000) * audioTimescale))
      return samples
    })
    audioDuration = audioDurations.reduce((sum, value) => sum + value, 0)
    const audioMovieDuration = Math.round((audioDuration / audioTimescale) * movieTimescale)
    const audioTable = concat([
      stts(audioDurations),
      stsc(audioSamples.length),
      stsz(audioSamples.map((sample) => sample.data.length)),
      stco(0),
    ])
    audioTrak = trak(
      2,
      0,
      0,
      audioMovieDuration,
      mdia(
        'soun',
        audioTimescale,
        audioDuration,
        audioSampleEntry(audioTimescale, options.audioChannels ?? 2, options.audioDescription ?? defaultAsc()),
        audioTable,
      ),
    )
  }

  const ftyp = box('ftyp', concat([
    new TextEncoder().encode('isom'),
    u32(0x200),
    new TextEncoder().encode('isomiso2avc1mp41'),
  ]))
  const mvhd = fullBox('mvhd', 0, 0, concat([
    u32(0), u32(0), u32(movieTimescale), u32(Math.max(movieDuration, 1)),
    u32(0x00010000), u16(0x0100), u16(0), new Uint8Array(8),
    identityMatrix(),
    new Uint8Array(24),
    u32(audioTrak ? 3 : 2),
  ]))

  const mdatPayload = concat([
    ...options.videoSamples.map((sample) => sample.data),
    ...audioSamples.map((sample) => sample.data),
  ])
  const mdat = box('mdat', mdatPayload)

  const moovWithoutOffsets = box('moov', concat([mvhd, videoTrak, ...(audioTrak ? [audioTrak] : [])]))
  const videoOffset = ftyp.length + moovWithoutOffsets.length + 8
  const audioOffset = videoOffset + options.videoSamples.reduce((sum, sample) => sum + sample.data.length, 0)

  const patchedVideoTable = concat([
    stts(videoDurations),
    stsc(options.videoSamples.length),
    stsz(options.videoSamples.map((sample) => sample.data.length)),
    stco(videoOffset),
    stss(options.videoSamples),
  ])
  const patchedVideoTrak = trak(
    1,
    options.width,
    options.height,
    movieDuration,
    mdia('vide', videoTimescale, videoDuration, videoSampleEntry(options.width, options.height, options.videoDescription ?? defaultAvcC()), patchedVideoTable),
  )

  let patchedAudioTrak: Uint8Array | null = null
  if (audioTrak && audioSamples.length > 0) {
    const audioDurations = audioSamples.map((sample) => Math.max(1, Math.round((sample.durationUs / 1_000_000) * audioTimescale)))
    const audioMovieDuration = Math.round((audioDuration / audioTimescale) * movieTimescale)
    patchedAudioTrak = trak(
      2,
      0,
      0,
      audioMovieDuration,
      mdia(
        'soun',
        audioTimescale,
        audioDuration,
        audioSampleEntry(audioTimescale, options.audioChannels ?? 2, options.audioDescription ?? defaultAsc()),
        concat([
          stts(audioDurations),
          stsc(audioSamples.length),
          stsz(audioSamples.map((sample) => sample.data.length)),
          stco(audioOffset),
        ]),
      ),
    )
  }

  const moov = box('moov', concat([mvhd, patchedVideoTrak, ...(patchedAudioTrak ? [patchedAudioTrak] : [])]))
  const bytes = concat([ftyp, moov, mdat])
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy], { type: 'video/mp4' })
}
