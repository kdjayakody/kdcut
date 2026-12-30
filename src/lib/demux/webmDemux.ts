import type { DemuxAudioTrack, DemuxSample, DemuxVideoTrack, DemuxedMedia } from './types'

interface Vint {
  value: number
  length: number
  unknown: boolean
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

function readUnsigned(bytes: Uint8Array, offset: number, size: number): number {
  let value = 0
  for (let i = 0; i < size; i += 1) value = value * 256 + bytes[offset + i]
  return value
}

function readFloat(bytes: Uint8Array, offset: number, size: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, size)
  return size === 4 ? view.getFloat32(0) : view.getFloat64(0)
}

function readString(bytes: Uint8Array, offset: number, size: number): string {
  return new TextDecoder().decode(bytes.subarray(offset, offset + size)).replace(/\0+$/g, '')
}

interface Element {
  id: number
  dataStart: number
  dataEnd: number
}

function readElement(bytes: Uint8Array, offset: number, limit: number): { element: Element; next: number } | null {
  const id = readVint(bytes, offset, true)
  if (!id) return null
  const size = readVint(bytes, offset + id.length, false)
  if (!size) return null
  const dataStart = offset + id.length + size.length
  const dataEnd = size.unknown ? limit : Math.min(limit, dataStart + size.value)
  return { element: { id: id.value, dataStart, dataEnd }, next: dataEnd }
}

const ID_SEGMENT = 0x18538067
const ID_INFO = 0x1549a966
const ID_TIMECODE_SCALE = 0x2ad7b1
const ID_DURATION = 0x4489
const ID_TRACKS = 0x1654ae6b
const ID_TRACK = 0xae
const ID_TRACK_NUMBER = 0xd7
const ID_TRACK_TYPE = 0x83
const ID_CODEC_ID = 0x86
const ID_CODEC_PRIVATE = 0x63a2
const ID_VIDEO = 0xe0
const ID_PIXEL_WIDTH = 0xb0
const ID_PIXEL_HEIGHT = 0xba
const ID_AUDIO = 0xe1
const ID_SAMPLING = 0xb5
const ID_CHANNELS = 0x9f
const ID_CLUSTER = 0x1f43b675
const ID_TIMECODE = 0xe7
const ID_SIMPLE_BLOCK = 0xa3
const ID_BLOCK_GROUP = 0xa0
const ID_BLOCK = 0xa1
const ID_BLOCK_DURATION = 0x9b
const ID_REFERENCE_BLOCK = 0xfb

function codecFromId(codecId: string): string {
  if (codecId === 'V_VP8') return 'vp8'
  if (codecId === 'V_VP9') return 'vp09.00.10.08'
  if (codecId === 'V_AV1') return 'av01.0.04M.08'
  if (codecId === 'V_MPEG4/ISO/AVC') return 'avc1.42E01E'
  if (codecId === 'A_OPUS') return 'opus'
  if (codecId === 'A_VORBIS') return 'vorbis'
  if (codecId === 'A_AAC') return 'mp4a.40.2'
  return codecId
}

function parseBlock(
  bytes: Uint8Array,
  start: number,
  end: number,
  clusterTimecode: number,
  timecodeScale: number,
  defaultDurationUs: number,
  keyFrameHint: boolean | null,
): { track: number; sample: DemuxSample } | null {
  const track = readVint(bytes, start, false)
  if (!track) return null
  const header = start + track.length
  if (header + 3 > end) return null
  const relative = (bytes[header] << 8) | bytes[header + 1]
  const signed = relative > 0x7fff ? relative - 0x10000 : relative
  const flags = bytes[header + 2]
  const keyFrame = keyFrameHint ?? ((flags & 0x80) !== 0)
  const timestampUs = Math.round(((clusterTimecode + signed) * timecodeScale) / 1000)
  return {
    track: track.value,
    sample: {
      timestampUs,
      durationUs: defaultDurationUs,
      keyFrame,
      data: bytes.slice(header + 3, end),
    },
  }
}

export function looksLikeWebm(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3
}

export function demuxWebm(buffer: ArrayBuffer): DemuxedMedia {
  const bytes = new Uint8Array(buffer)
  let offset = 0
  let segment: Element | null = null
  while (offset < bytes.length) {
    const next = readElement(bytes, offset, bytes.length)
    if (!next) break
    if (next.element.id === ID_SEGMENT) {
      segment = next.element
      break
    }
    offset = next.next
  }
  if (!segment) throw new Error('WebM file is missing a Segment element.')

  let timecodeScale = 1_000_000
  let durationTicks: number | null = null
  const videoTracks = new Map<number, DemuxVideoTrack>()
  const audioTracks = new Map<number, DemuxAudioTrack>()

  offset = segment.dataStart
  while (offset < segment.dataEnd) {
    const next = readElement(bytes, offset, segment.dataEnd)
    if (!next) break
    const { element } = next
    if (element.id === ID_INFO) {
      let info = element.dataStart
      while (info < element.dataEnd) {
        const child = readElement(bytes, info, element.dataEnd)
        if (!child) break
        const size = child.element.dataEnd - child.element.dataStart
        if (child.element.id === ID_TIMECODE_SCALE) {
          timecodeScale = readUnsigned(bytes, child.element.dataStart, size) || timecodeScale
        } else if (child.element.id === ID_DURATION) {
          durationTicks = readFloat(bytes, child.element.dataStart, size)
        }
        info = child.next
      }
    } else if (element.id === ID_TRACKS) {
      let trackOffset = element.dataStart
      while (trackOffset < element.dataEnd) {
        const trackEl = readElement(bytes, trackOffset, element.dataEnd)
        if (!trackEl) break
        if (trackEl.element.id === ID_TRACK) {
          let number = 0
          let type = 0
          let codecId = ''
          let description: Uint8Array | undefined
          let width = 0
          let height = 0
          let sampleRate = 48000
          let channels = 2
          let inner = trackEl.element.dataStart
          while (inner < trackEl.element.dataEnd) {
            const child = readElement(bytes, inner, trackEl.element.dataEnd)
            if (!child) break
            const size = child.element.dataEnd - child.element.dataStart
            if (child.element.id === ID_TRACK_NUMBER) number = readUnsigned(bytes, child.element.dataStart, size)
            else if (child.element.id === ID_TRACK_TYPE) type = readUnsigned(bytes, child.element.dataStart, size)
            else if (child.element.id === ID_CODEC_ID) codecId = readString(bytes, child.element.dataStart, size)
            else if (child.element.id === ID_CODEC_PRIVATE) description = bytes.slice(child.element.dataStart, child.element.dataEnd)
            else if (child.element.id === ID_VIDEO) {
              let video = child.element.dataStart
              while (video < child.element.dataEnd) {
                const field = readElement(bytes, video, child.element.dataEnd)
                if (!field) break
                const fieldSize = field.element.dataEnd - field.element.dataStart
                if (field.element.id === ID_PIXEL_WIDTH) width = readUnsigned(bytes, field.element.dataStart, fieldSize)
                if (field.element.id === ID_PIXEL_HEIGHT) height = readUnsigned(bytes, field.element.dataStart, fieldSize)
                video = field.next
              }
            } else if (child.element.id === ID_AUDIO) {
              let audio = child.element.dataStart
              while (audio < child.element.dataEnd) {
                const field = readElement(bytes, audio, child.element.dataEnd)
                if (!field) break
                const fieldSize = field.element.dataEnd - field.element.dataStart
                if (field.element.id === ID_SAMPLING) sampleRate = readFloat(bytes, field.element.dataStart, fieldSize)
                if (field.element.id === ID_CHANNELS) channels = readUnsigned(bytes, field.element.dataStart, fieldSize)
                audio = field.next
              }
            }
            inner = child.next
          }
          if (type === 1) {
            videoTracks.set(number, {
              id: number,
              codec: codecFromId(codecId),
              codedWidth: width,
              codedHeight: height,
              description,
              samples: [],
            })
          } else if (type === 2) {
            audioTracks.set(number, {
              id: number,
              codec: codecFromId(codecId),
              sampleRate,
              numberOfChannels: channels,
              description,
              samples: [],
            })
          }
        }
        trackOffset = trackEl.next
      }
    } else if (element.id === ID_CLUSTER) {
      let clusterTimecode = 0
      let cluster = element.dataStart
      const pending: Array<{ track: number; sample: DemuxSample }> = []
      while (cluster < element.dataEnd) {
        const child = readElement(bytes, cluster, element.dataEnd)
        if (!child) break
        if (child.element.id === ID_TIMECODE) {
          clusterTimecode = readUnsigned(bytes, child.element.dataStart, child.element.dataEnd - child.element.dataStart)
        } else if (child.element.id === ID_SIMPLE_BLOCK) {
          const parsed = parseBlock(
            bytes,
            child.element.dataStart,
            child.element.dataEnd,
            clusterTimecode,
            timecodeScale,
            0,
            null,
          )
          if (parsed) pending.push(parsed)
        } else if (child.element.id === ID_BLOCK_GROUP) {
          let group = child.element.dataStart
          let block: { track: number; sample: DemuxSample } | null = null
          let durationUs = 0
          let hasReference = false
          while (group < child.element.dataEnd) {
            const field = readElement(bytes, group, child.element.dataEnd)
            if (!field) break
            if (field.element.id === ID_BLOCK) {
              block = parseBlock(
                bytes,
                field.element.dataStart,
                field.element.dataEnd,
                clusterTimecode,
                timecodeScale,
                0,
                null,
              )
            } else if (field.element.id === ID_BLOCK_DURATION) {
              durationUs = Math.round(
                (readUnsigned(bytes, field.element.dataStart, field.element.dataEnd - field.element.dataStart) * timecodeScale) / 1000,
              )
            } else if (field.element.id === ID_REFERENCE_BLOCK) {
              hasReference = true
            }
            group = field.next
          }
          if (block) {
            block.sample.keyFrame = !hasReference
            if (durationUs > 0) block.sample.durationUs = durationUs
            pending.push(block)
          }
        }
        cluster = child.next
      }
      pending.sort((a, b) => a.sample.timestampUs - b.sample.timestampUs)
      for (let i = 0; i < pending.length; i += 1) {
        const current = pending[i]
        const nextSample = pending.slice(i + 1).find((item) => item.track === current.track)
        if (current.sample.durationUs <= 0) {
          current.sample.durationUs = nextSample
            ? Math.max(1, nextSample.sample.timestampUs - current.sample.timestampUs)
            : 33_333
        }
        videoTracks.get(current.track)?.samples.push(current.sample)
        audioTracks.get(current.track)?.samples.push(current.sample)
      }
    }
    offset = next.next
  }

  const video = [...videoTracks.values()][0] ?? null
  const audio = [...audioTracks.values()][0] ?? null
  if (!video && !audio) throw new Error('WebM file has no audio or video track.')
  const lastVideo = video?.samples.at(-1)
  const lastAudio = audio?.samples.at(-1)
  const measured = Math.max(
    lastVideo ? (lastVideo.timestampUs + lastVideo.durationUs) / 1_000_000 : 0,
    lastAudio ? (lastAudio.timestampUs + lastAudio.durationUs) / 1_000_000 : 0,
  )
  const durationSec = durationTicks && durationTicks > 0 ? (durationTicks * timecodeScale) / 1e9 : measured
  return { container: 'webm', durationSec, video, audio }
}
