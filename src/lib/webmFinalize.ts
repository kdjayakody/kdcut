/** Rewrite a MediaRecorder WebM so it carries Duration and Cues like the WebCodecs muxer. */

const ID_SEGMENT = 0x18538067
const ID_INFO = 0x1549a966
const ID_TIMECODE_SCALE = 0x2ad7b1
const ID_DURATION = 0x4489
const ID_CLUSTER = 0x1f43b675
const ID_TIMECODE = 0xe7
const ID_CUES = 0x1c53bb6b
const ID_CUE_POINT = 0xbb
const ID_CUE_TIME = 0xb3
const ID_CUE_TRACK_POSITIONS = 0xb7
const ID_CUE_TRACK = 0xf7
const ID_CUE_CLUSTER_POSITION = 0xf1

interface Vint {
  value: number
  length: number
  unknown: boolean
}

interface Element {
  id: number
  start: number
  dataStart: number
  dataEnd: number
}

function readVint(bytes: Uint8Array, offset: number, keepMarker: boolean): Vint | null {
  if (offset >= bytes.length) return null
  const first = bytes[offset]
  if (first === 0) return null
  let length = 1
  let mask = 0x80
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1
    length += 1
  }
  if (length > 8 || offset + length > bytes.length) return null
  let value = keepMarker ? first : first & (mask - 1)
  let unknown = !keepMarker && (first & (mask - 1)) === mask - 1
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + bytes[offset + i]
    if (!keepMarker && bytes[offset + i] !== 0xff) unknown = false
  }
  return { value, length, unknown }
}

function readElement(bytes: Uint8Array, offset: number, limit: number): { element: Element; next: number } | null {
  const id = readVint(bytes, offset, true)
  if (!id) return null
  const size = readVint(bytes, offset + id.length, false)
  if (!size) return null
  const dataStart = offset + id.length + size.length
  const dataEnd = size.unknown ? limit : Math.min(limit, dataStart + size.value)
  return { element: { id: id.value, start: offset, dataStart, dataEnd }, next: dataEnd }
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

function readUnsigned(bytes: Uint8Array, offset: number, size: number): number {
  let value = 0
  for (let i = 0; i < size; i += 1) value = value * 256 + bytes[offset + i]
  return value
}

function children(bytes: Uint8Array, start: number, end: number): Element[] {
  const items: Element[] = []
  let offset = start
  while (offset < end) {
    const parsed = readElement(bytes, offset, end)
    if (!parsed) break
    items.push(parsed.element)
    if (parsed.next <= offset) break
    offset = parsed.next
  }
  return items
}

function clusterTimecode(bytes: Uint8Array, cluster: Element): number {
  for (const child of children(bytes, cluster.dataStart, cluster.dataEnd)) {
    if (child.id === ID_TIMECODE) return readUnsigned(bytes, child.dataStart, child.dataEnd - child.dataStart)
  }
  return 0
}

function infoHasDuration(bytes: Uint8Array, info: Element): boolean {
  return children(bytes, info.dataStart, info.dataEnd).some((child) => child.id === ID_DURATION)
}

function infoTimecodeScale(bytes: Uint8Array, info: Element): number {
  for (const child of children(bytes, info.dataStart, info.dataEnd)) {
    if (child.id === ID_TIMECODE_SCALE) {
      const scale = readUnsigned(bytes, child.dataStart, child.dataEnd - child.dataStart)
      if (scale > 0) return scale
    }
  }
  return 1_000_000
}

function withDuration(bytes: Uint8Array, info: Element, durationMs: number): Uint8Array {
  const payload = bytes.subarray(info.dataStart, info.dataEnd)
  if (infoHasDuration(bytes, info)) return bytes.subarray(info.start, info.dataEnd)
  const scale = infoTimecodeScale(bytes, info)
  const durationTicks = (durationMs * 1_000_000) / scale
  return element([0x15, 0x49, 0xa9, 0x66], concat([payload, float64Element([0x44, 0x89], durationTicks)]))
}

function buildCues(clusterTimes: number[], clusterPositions: number[]): Uint8Array {
  const points = clusterTimes.map((time, index) => element([ID_CUE_POINT], concat([
    uintElement([ID_CUE_TIME], Math.max(0, Math.round(time))),
    element([ID_CUE_TRACK_POSITIONS], concat([
      uintElement([ID_CUE_TRACK], 1),
      uintElement([ID_CUE_CLUSTER_POSITION], clusterPositions[index] ?? 0),
    ])),
  ])))
  return element([0x1c, 0x53, 0xbb, 0x6b], concat(points))
}

/**
 * Ensures a WebM blob stores Duration in Segment Info and a Cues index.
 * MediaRecorder files usually omit both, which leaves players with an unknown length.
 */
export async function finalizeRecordedWebm(blob: Blob, durationSeconds: number): Promise<Blob> {
  if (!blob.type.includes('webm') && blob.type !== '') return blob
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const durationMs = Math.max(1, durationSeconds * 1000)

  let offset = 0
  const header = readElement(bytes, offset, bytes.length)
  if (!header) return blob
  offset = header.next
  const segment = readElement(bytes, offset, bytes.length)
  if (!segment || segment.element.id !== ID_SEGMENT) return blob

  const parts = children(bytes, segment.element.dataStart, segment.element.dataEnd)
  const info = parts.find((part) => part.id === ID_INFO)
  if (!info) return blob
  const hasCues = parts.some((part) => part.id === ID_CUES)
  const needsDuration = !infoHasDuration(bytes, info)
  if (!needsDuration && hasCues) return blob

  const rewritten: Uint8Array[] = []
  const clusters: Element[] = []
  for (const part of parts) {
    if (part.id === ID_CUES) continue
    if (part.id === ID_CLUSTER) {
      clusters.push(part)
      rewritten.push(bytes.subarray(part.start, part.dataEnd))
      continue
    }
    if (part.id === ID_INFO) rewritten.push(needsDuration ? withDuration(bytes, info, durationMs) : bytes.subarray(part.start, part.dataEnd))
    else rewritten.push(bytes.subarray(part.start, part.dataEnd))
  }

  if (!hasCues) {
    const prefixSize = rewritten.reduce((sum, part) => sum + part.length, 0) - clusters.reduce((sum, part) => sum + (part.dataEnd - part.start), 0)
    const clusterTimes: number[] = []
    const clusterPositions: number[] = []
    let cursor = prefixSize
    for (const cluster of clusters) {
      clusterTimes.push(clusterTimecode(bytes, cluster))
      clusterPositions.push(cursor)
      cursor += cluster.dataEnd - cluster.start
    }
    rewritten.push(buildCues(clusterTimes, clusterPositions))
  }

  const segmentPayload = concat(rewritten)
  const segmentBytes = concat([
    new Uint8Array([0x18, 0x53, 0x80, 0x67]),
    vintSize(segmentPayload.length),
    segmentPayload,
  ])
  const out = concat([bytes.subarray(header.element.start, header.element.dataEnd), segmentBytes])
  const copy = new Uint8Array(out.byteLength)
  copy.set(out)
  return new Blob([copy], { type: blob.type || 'video/webm' })
}
