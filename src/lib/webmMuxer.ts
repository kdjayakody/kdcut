/** Minimal WebM muxer for locally encoded frames. No network, no wasm. */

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

function vintSize(value: number): Uint8Array {
  if (value < 0x7f) return new Uint8Array([0x80 | value])
  if (value < 0x3fff) return new Uint8Array([0x40 | (value >> 8), value & 0xff])
  if (value < 0x1fffff) return new Uint8Array([0x20 | (value >> 16), (value >> 8) & 0xff, value & 0xff])
  return new Uint8Array([
    0x10 | (value >> 24),
    (value >> 16) & 0xff,
    (value >> 8) & 0xff,
    value & 0xff,
  ])
}

function element(id: number[], payload: Uint8Array): Uint8Array {
  return concat([new Uint8Array(id), vintSize(payload.length), payload])
}

function uintBytes(value: number): Uint8Array {
  if (value < 0x100) return new Uint8Array([value])
  if (value < 0x10000) return new Uint8Array([value >> 8, value & 0xff])
  if (value < 0x1000000) return new Uint8Array([value >> 16, (value >> 8) & 0xff, value & 0xff])
  return new Uint8Array([value >>> 24, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff])
}

function uintElement(id: number[], value: number): Uint8Array {
  return element(id, uintBytes(value))
}

function float64Element(id: number[], value: number): Uint8Array {
  const payload = new Uint8Array(8)
  new DataView(payload.buffer).setFloat64(0, value)
  return element(id, payload)
}

function stringElement(id: number[], value: string): Uint8Array {
  return element(id, new TextEncoder().encode(value))
}

export interface MuxedFrame {
  timestampMs: number
  keyFrame: boolean
  data: Uint8Array
}

export interface MuxedAudioPacket {
  timestampMs: number
  data: Uint8Array
}

export function muxVp8Webm(options: {
  width: number
  height: number
  durationMs: number
  frames: MuxedFrame[]
}): Blob {
  return muxWebm({
    width: options.width,
    height: options.height,
    durationMs: options.durationMs,
    videoCodec: 'V_VP8',
    frames: options.frames,
  })
}

export function muxWebm(options: {
  width: number
  height: number
  durationMs: number
  videoCodec?: string
  audioCodec?: string
  sampleRate?: number
  channels?: number
  frames: MuxedFrame[]
  audio?: MuxedAudioPacket[]
}): Blob {
  const ebml = element([0x1a, 0x45, 0xdf, 0xa3], concat([
    uintElement([0x42, 0x86], 1),
    uintElement([0x42, 0xf7], 1),
    uintElement([0x42, 0xf2], 4),
    uintElement([0x42, 0xf3], 8),
    stringElement([0x42, 0x82], 'webm'),
    uintElement([0x42, 0x87], 2),
    uintElement([0x42, 0x85], 2),
  ]))

  const info = element([0x15, 0x49, 0xa9, 0x66], concat([
    uintElement([0x2a, 0xd7, 0xb1], 1_000_000),
    float64Element([0x44, 0x89], options.durationMs),
    stringElement([0x4d, 0x80], 'KDCut'),
    stringElement([0x57, 0x41], 'KDCut'),
  ]))

  const video = element([0xe0], concat([
    uintElement([0xb0], options.width),
    uintElement([0xba], options.height),
  ]))
  const track = element([0xae], concat([
    uintElement([0xd7], 1),
    uintElement([0x73, 0xc5], 1),
    uintElement([0x83], 1),
    stringElement([0x86], options.videoCodec ?? 'V_VP9'),
    video,
  ]))
  const audioTrack = options.audio && options.audio.length > 0
    ? element([0xae], concat([
      uintElement([0xd7], 2),
      uintElement([0x73, 0xc5], 2),
      uintElement([0x83], 2),
      stringElement([0x86], options.audioCodec ?? 'A_OPUS'),
      element([0xe1], concat([
        float64Element([0xb5], options.sampleRate ?? 48000),
        uintElement([0x9f], options.channels ?? 2),
      ])),
    ]))
    : null
  const tracks = element([0x16, 0x54, 0xae, 0x6b], concat([track, ...(audioTrack ? [audioTrack] : [])]))

  const clusters: Uint8Array[] = []
  let clusterStart = 0
  let clusterParts: Uint8Array[] = [uintElement([0xe7], 0)]

  const flushCluster = () => {
    if (clusterParts.length <= 1) return
    clusters.push(element([0x1f, 0x43, 0xb6, 0x75], concat(clusterParts)))
  }

  for (const frame of options.frames) {
    if (frame.timestampMs - clusterStart >= 30_000 && clusterParts.length > 1) {
      flushCluster()
      clusterStart = frame.timestampMs
      clusterParts = [uintElement([0xe7], clusterStart)]
    }
    const relative = Math.max(0, Math.round(frame.timestampMs - clusterStart))
    const header = new Uint8Array(4)
    header[0] = 0x81
    header[1] = (relative >> 8) & 0xff
    header[2] = relative & 0xff
    header[3] = frame.keyFrame ? 0x80 : 0x00
    clusterParts.push(element([0xa3], concat([header, frame.data])))
  }
  for (const packet of options.audio ?? []) {
    if (packet.timestampMs - clusterStart >= 30_000 && clusterParts.length > 1) {
      flushCluster()
      clusterStart = packet.timestampMs
      clusterParts = [uintElement([0xe7], clusterStart)]
    }
    const relative = Math.max(0, Math.round(packet.timestampMs - clusterStart))
    const header = new Uint8Array(4)
    header[0] = 0x82
    header[1] = (relative >> 8) & 0xff
    header[2] = relative & 0xff
    header[3] = 0x80
    clusterParts.push(element([0xa3], concat([header, packet.data])))
  }
  flushCluster()

  const cues = buildCues(options.frames)
  const segmentPayload = concat([info, tracks, ...clusters, cues])
  const segment = concat([
    new Uint8Array([0x18, 0x53, 0x80, 0x67]),
    vintSize(segmentPayload.length),
    segmentPayload,
  ])
  const bytes = concat([ebml, segment])
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy], { type: 'video/webm' })
}

function buildCues(frames: MuxedFrame[]): Uint8Array {
  const points: Uint8Array[] = []
  for (const frame of frames) {
    if (!frame.keyFrame) continue
    points.push(element([0xbb], concat([
      uintElement([0xb3], Math.max(0, Math.round(frame.timestampMs))),
      element([0xb7], concat([
        uintElement([0xf7], 1),
        uintElement([0xf1], 0),
      ])),
    ])))
  }
  return element([0x1c, 0x53, 0xbb, 0x6b], concat(points))
}
