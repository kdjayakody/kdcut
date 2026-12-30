import type { DemuxAudioTrack, DemuxSample, DemuxVideoTrack, DemuxedMedia } from './types'

interface Box {
  type: string
  start: number
  header: number
  end: number
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset)
}

function fourcc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
}

function boxes(bytes: Uint8Array, start: number, end: number): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: Box[] = []
  let offset = start
  while (offset + 8 <= end) {
    let size = readU32(view, offset)
    const type = fourcc(bytes, offset + 4)
    let header = 8
    if (size === 1) {
      if (offset + 16 > end) break
      const high = readU32(view, offset + 8)
      const low = readU32(view, offset + 12)
      size = high * 2 ** 32 + low
      header = 16
    } else if (size === 0) {
      size = end - offset
    }
    if (size < header || offset + size > end) break
    out.push({ type, start: offset, header, end: offset + size })
    offset += size
  }
  return out
}

function findBox(bytes: Uint8Array, start: number, end: number, type: string): Box | null {
  return boxes(bytes, start, end).find((box) => box.type === type) ?? null
}

function findPath(bytes: Uint8Array, start: number, end: number, path: string[]): Box | null {
  let currentStart = start
  let currentEnd = end
  let found: Box | null = null
  for (const type of path) {
    found = findBox(bytes, currentStart, currentEnd, type)
    if (!found) return null
    currentStart = found.start + found.header
    currentEnd = found.end
  }
  return found
}

function payload(box: Box): { start: number; end: number } {
  return { start: box.start + box.header, end: box.end }
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function parseAvcC(bytes: Uint8Array, start: number, end: number): { codec: string; description: Uint8Array } {
  const description = bytes.slice(start, end)
  const profile = description[1] ?? 0x42
  const compat = description[2] ?? 0
  const level = description[3] ?? 0x1e
  return { codec: `avc1.${hex2(profile)}${hex2(compat)}${hex2(level)}`, description }
}

function parseHvcC(bytes: Uint8Array, start: number, end: number): { codec: string; description: Uint8Array } {
  const description = bytes.slice(start, end)
  return { codec: 'hvc1.1.6.L93.B0', description }
}

function parseEsds(bytes: Uint8Array, start: number, end: number): { codec: string; description?: Uint8Array } {
  // Walk ES descriptors looking for DecoderSpecificInfo (tag 0x05) and object type 0x40 (AAC).
  let offset = start + 4
  const readDescriptor = (): { tag: number; start: number; end: number } | null => {
    if (offset >= end) return null
    const tag = bytes[offset]
    offset += 1
    let size = 0
    for (let i = 0; i < 4 && offset < end; i += 1) {
      const value = bytes[offset]
      offset += 1
      size = (size << 7) | (value & 0x7f)
      if ((value & 0x80) === 0) break
    }
    const bodyStart = offset
    const bodyEnd = Math.min(end, offset + size)
    offset = bodyEnd
    return { tag, start: bodyStart, end: bodyEnd }
  }

  const es = readDescriptor()
  if (!es || es.tag !== 0x03) return { codec: 'mp4a.40.2' }
  offset = es.start + 3
  const decoder = readDescriptor()
  if (!decoder || decoder.tag !== 0x04) return { codec: 'mp4a.40.2' }
  const objectType = bytes[decoder.start]
  offset = decoder.start + 13
  const specific = readDescriptor()
  const description = specific && specific.tag === 0x05 ? bytes.slice(specific.start, specific.end) : undefined
  if (objectType === 0x40) return { codec: 'mp4a.40.2', description }
  if (objectType === 0x69 || objectType === 0x6b) return { codec: 'mp3', description }
  return { codec: 'mp4a.40.2', description }
}

interface SttsEntry { count: number; delta: number }
interface CttsEntry { count: number; offset: number }
interface StscEntry { firstChunk: number; samplesPerChunk: number }

function parseStts(view: DataView, start: number): SttsEntry[] {
  const count = view.getUint32(start + 4)
  const entries: SttsEntry[] = []
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    entries.push({ count: view.getUint32(offset), delta: view.getUint32(offset + 4) })
    offset += 8
  }
  return entries
}

function parseCtts(view: DataView, start: number, version: number): CttsEntry[] {
  const count = view.getUint32(start + 4)
  const entries: CttsEntry[] = []
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    entries.push({
      count: view.getUint32(offset),
      offset: version === 1 ? view.getInt32(offset + 4) : view.getUint32(offset + 4),
    })
    offset += 8
  }
  return entries
}

function parseStsc(view: DataView, start: number): StscEntry[] {
  const count = view.getUint32(start + 4)
  const entries: StscEntry[] = []
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    entries.push({ firstChunk: view.getUint32(offset), samplesPerChunk: view.getUint32(offset + 4) })
    offset += 12
  }
  return entries
}

function parseStsz(view: DataView, start: number): number[] {
  const uniform = view.getUint32(start + 4)
  const count = view.getUint32(start + 8)
  if (uniform > 0) return Array.from({ length: count }, () => uniform)
  const sizes: number[] = []
  let offset = start + 12
  for (let i = 0; i < count; i += 1) {
    sizes.push(view.getUint32(offset))
    offset += 4
  }
  return sizes
}

function parseChunkOffsets(view: DataView, start: number, wide: boolean): number[] {
  const count = view.getUint32(start + 4)
  const offsets: number[] = []
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    if (wide) {
      const high = view.getUint32(offset)
      const low = view.getUint32(offset + 4)
      offsets.push(high * 2 ** 32 + low)
      offset += 8
    } else {
      offsets.push(view.getUint32(offset))
      offset += 4
    }
  }
  return offsets
}

function parseStss(view: DataView, start: number): Set<number> {
  const count = view.getUint32(start + 4)
  const keys = new Set<number>()
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    keys.add(view.getUint32(offset))
    offset += 4
  }
  return keys
}

function expandDeltas(entries: SttsEntry[], sampleCount: number): number[] {
  const deltas: number[] = []
  for (const entry of entries) {
    for (let i = 0; i < entry.count && deltas.length < sampleCount; i += 1) deltas.push(entry.delta)
  }
  while (deltas.length < sampleCount) deltas.push(deltas[deltas.length - 1] ?? 1)
  return deltas
}

function expandCtts(entries: CttsEntry[], sampleCount: number): number[] {
  if (entries.length === 0) return Array.from({ length: sampleCount }, () => 0)
  const offsets: number[] = []
  for (const entry of entries) {
    for (let i = 0; i < entry.count && offsets.length < sampleCount; i += 1) offsets.push(entry.offset)
  }
  while (offsets.length < sampleCount) offsets.push(0)
  return offsets
}

function sampleOffsets(sizes: number[], stsc: StscEntry[], chunks: number[]): number[] {
  const offsets: number[] = []
  let sampleIndex = 0
  for (let chunk = 1; chunk <= chunks.length; chunk += 1) {
    let samplesPerChunk = stsc[0]?.samplesPerChunk ?? 1
    for (let i = 0; i < stsc.length; i += 1) {
      const next = stsc[i + 1]
      if (chunk >= stsc[i].firstChunk && (!next || chunk < next.firstChunk)) {
        samplesPerChunk = stsc[i].samplesPerChunk
        break
      }
    }
    let offset = chunks[chunk - 1]
    for (let i = 0; i < samplesPerChunk && sampleIndex < sizes.length; i += 1) {
      offsets.push(offset)
      offset += sizes[sampleIndex]
      sampleIndex += 1
    }
  }
  return offsets
}

function mdhdTimescale(view: DataView, box: Box): { timescale: number; duration: number } {
  const start = box.start + box.header
  const version = view.getUint8(start)
  if (version === 1) {
    return { timescale: view.getUint32(start + 20), duration: Number(view.getBigUint64(start + 24)) }
  }
  return { timescale: view.getUint32(start + 12), duration: view.getUint32(start + 16) }
}

/** Media time, in media timescale units, where the track's first edit starts. */
function editStartMediaTime(bytes: Uint8Array, trak: Box): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const trakBody = payload(trak)
  const elst = findPath(bytes, trakBody.start, trakBody.end, ['edts', 'elst'])
  if (!elst) return 0
  const start = elst.start + elst.header
  const version = view.getUint8(start)
  const count = view.getUint32(start + 4)
  let offset = start + 8
  for (let i = 0; i < count; i += 1) {
    let mediaTime: number
    if (version === 1) {
      if (offset + 20 > elst.end) break
      mediaTime = Number(view.getBigInt64(offset + 8))
      offset += 20
    } else {
      if (offset + 12 > elst.end) break
      mediaTime = view.getInt32(offset + 4)
      offset += 12
    }
    // media_time -1 is an empty edit (a delay); the next entry starts the media.
    if (mediaTime >= 0) return mediaTime
  }
  return 0
}

function parseTrack(bytes: Uint8Array, trak: Box): DemuxVideoTrack | DemuxAudioTrack | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const trakBody = payload(trak)
  const mdia = findBox(bytes, trakBody.start, trakBody.end, 'mdia')
  if (!mdia) return null
  const mdiaBody = payload(mdia)
  const hdlr = findBox(bytes, mdiaBody.start, mdiaBody.end, 'hdlr')
  const mdhd = findBox(bytes, mdiaBody.start, mdiaBody.end, 'mdhd')
  const minf = findBox(bytes, mdiaBody.start, mdiaBody.end, 'minf')
  if (!hdlr || !mdhd || !minf) return null
  const handler = fourcc(bytes, hdlr.start + hdlr.header + 8)
  const { timescale } = mdhdTimescale(view, mdhd)
  const stbl = findPath(bytes, minf.start + minf.header, minf.end, ['stbl'])
  if (!stbl) return null
  const stblBody = payload(stbl)
  const stsd = findBox(bytes, stblBody.start, stblBody.end, 'stsd')
  const stts = findBox(bytes, stblBody.start, stblBody.end, 'stts')
  const stsc = findBox(bytes, stblBody.start, stblBody.end, 'stsc')
  const stsz = findBox(bytes, stblBody.start, stblBody.end, 'stsz')
  const stco = findBox(bytes, stblBody.start, stblBody.end, 'stco')
  const co64 = findBox(bytes, stblBody.start, stblBody.end, 'co64')
  const stss = findBox(bytes, stblBody.start, stblBody.end, 'stss')
  const ctts = findBox(bytes, stblBody.start, stblBody.end, 'ctts')
  if (!stsd || !stts || !stsc || !stsz || (!stco && !co64)) return null

  const sizes = parseStsz(view, stsz.start + stsz.header)
  const chunkOffsets = parseChunkOffsets(view, (stco ?? co64)!.start + (stco ?? co64)!.header, Boolean(co64))
  const sampleChunkOffsets = sampleOffsets(sizes, parseStsc(view, stsc.start + stsc.header), chunkOffsets)
  const deltas = expandDeltas(parseStts(view, stts.start + stts.header), sizes.length)
  const composition = expandCtts(
    ctts ? parseCtts(view, ctts.start + ctts.header, view.getUint8(ctts.start + ctts.header)) : [],
    sizes.length,
  )
  const keys = stss ? parseStss(view, stss.start + stss.header) : null

  const samples: DemuxSample[] = []
  let dts = 0
  for (let i = 0; i < sizes.length; i += 1) {
    const pts = dts + composition[i]
    const timestampUs = Math.round((pts / timescale) * 1_000_000)
    const durationUs = Math.max(1, Math.round((deltas[i] / timescale) * 1_000_000))
    const offset = sampleChunkOffsets[i]
    samples.push({
      timestampUs,
      durationUs,
      keyFrame: keys ? keys.has(i + 1) : true,
      data: bytes.slice(offset, offset + sizes[i]),
    })
    dts += deltas[i]
  }

  // Honour the edit list so timestamps match what players and media elements show.
  const editStart = editStartMediaTime(bytes, trak)
  if (editStart > 0) {
    const shiftUs = Math.round((editStart / timescale) * 1_000_000)
    for (const sample of samples) sample.timestampUs -= shiftUs
  }

  const stsdBody = payload(stsd)
  const entry = boxes(bytes, stsdBody.start + 8, stsdBody.end)[0]
  if (!entry) return null
  const entryBody = payload(entry)

  if (handler === 'vide') {
    let codec = entry.type
    let description: Uint8Array | undefined
    const avcC = findBox(bytes, entryBody.start + 78, entryBody.end, 'avcC')
    const hvcC = findBox(bytes, entryBody.start + 78, entryBody.end, 'hvcC')
    if (avcC) {
      const parsed = parseAvcC(bytes, avcC.start + avcC.header, avcC.end)
      codec = parsed.codec
      description = parsed.description
    } else if (hvcC) {
      const parsed = parseHvcC(bytes, hvcC.start + hvcC.header, hvcC.end)
      codec = parsed.codec
      description = parsed.description
    } else if (entry.type === 'vp09') {
      codec = 'vp09.00.10.08'
    } else if (entry.type === 'av01') {
      codec = 'av01.0.04M.08'
    }
    const codedWidth = view.getUint16(entry.start + entry.header + 24)
    const codedHeight = view.getUint16(entry.start + entry.header + 26)
    return {
      id: 1,
      codec,
      codedWidth,
      codedHeight,
      description,
      samples,
    }
  }

  if (handler === 'soun') {
    const channelCount = view.getUint16(entry.start + entry.header + 16)
    const sampleRate = view.getUint32(entry.start + entry.header + 24) >>> 16
    let codec = entry.type === 'mp4a' ? 'mp4a.40.2' : entry.type
    let description: Uint8Array | undefined
    const esds = findBox(bytes, entryBody.start + 28, entryBody.end, 'esds')
    if (esds) {
      const parsed = parseEsds(bytes, esds.start + esds.header, esds.end)
      codec = parsed.codec
      description = parsed.description
    }
    return {
      id: 2,
      codec,
      sampleRate: sampleRate || 48000,
      numberOfChannels: channelCount || 2,
      description,
      samples,
    }
  }

  return null
}

export function demuxMp4(buffer: ArrayBuffer): DemuxedMedia {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const top = boxes(bytes, 0, bytes.length)
  const moov = top.find((box) => box.type === 'moov')
  if (!moov) throw new Error('MP4 file is missing a movie header.')
  const moovBody = payload(moov)
  const mvhd = findBox(bytes, moovBody.start, moovBody.end, 'mvhd')
  let durationSec = 0
  if (mvhd) {
    const start = mvhd.start + mvhd.header
    const version = view.getUint8(start)
    if (version === 1) {
      const timescale = view.getUint32(start + 20)
      durationSec = Number(view.getBigUint64(start + 24)) / Math.max(1, timescale)
    } else {
      const timescale = view.getUint32(start + 12)
      durationSec = view.getUint32(start + 16) / Math.max(1, timescale)
    }
  }

  let video: DemuxVideoTrack | null = null
  let audio: DemuxAudioTrack | null = null
  for (const trak of boxes(bytes, moovBody.start, moovBody.end).filter((box) => box.type === 'trak')) {
    const track = parseTrack(bytes, trak)
    if (!track) continue
    if ('codedWidth' in track && !video) video = track
    else if ('sampleRate' in track && !audio) audio = track
  }

  if (!video && !audio) throw new Error('MP4 file has no audio or video track.')
  const lastVideo = video?.samples.at(-1)
  const lastAudio = audio?.samples.at(-1)
  const measured = Math.max(
    lastVideo ? (lastVideo.timestampUs + lastVideo.durationUs) / 1_000_000 : 0,
    lastAudio ? (lastAudio.timestampUs + lastAudio.durationUs) / 1_000_000 : 0,
  )
  return {
    container: 'mp4',
    durationSec: durationSec > 0 ? durationSec : measured,
    video,
    audio,
  }
}

export function looksLikeMp4(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const type = fourcc(bytes, 4)
  return type === 'ftyp' || type === 'moov' || type === 'mdat' || type === 'free'
}
