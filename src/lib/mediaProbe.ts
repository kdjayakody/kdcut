import { demuxMedia, sniffContainer } from './demux/demuxMedia'

export interface ProbeTrack {
  kind: 'video' | 'audio'
  codec: string
  durationSec: number
  width?: number
  height?: number
  frameRate?: number
  variableFrameRate?: boolean
  rotation?: number
  sampleRate?: number
  channelCount?: number
  interlaced?: boolean
  colorPrimaries?: string
  transfer?: string
}

export interface ProbeSample {
  timestampUs: number
  durationUs: number
  keyFrame: boolean
  offset: number
  size: number
}

export interface MediaProbeResult {
  container: string
  durationSec: number
  tracks: ProbeTrack[]
  videoSamples: ProbeSample[]
  audioSamples: ProbeSample[]
  rotation: number
}

function rotationFromTkhd(bytes: Uint8Array): number {
  // Search for a tkhd box and read the 3x3 matrix. 90° clockwise is a=0,b=1,c=-1,d=0.
  for (let i = 0; i + 8 < bytes.length; i += 1) {
    if (bytes[i] === 0x74 && bytes[i + 1] === 0x6b && bytes[i + 2] === 0x68 && bytes[i + 3] === 0x64) {
      const start = i - 4
      if (start < 0) continue
      const version = bytes[start + 8]
      const matrixAt = start + 8 + (version === 1 ? 52 : 40)
      if (matrixAt + 16 > bytes.length) continue
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const a = view.getInt32(matrixAt) / 65536
      const b = view.getInt32(matrixAt + 4) / 65536
      if (Math.abs(a) < 0.1 && b > 0.9) return 90
      if (Math.abs(a) < 0.1 && b < -0.9) return 270
      if (a < -0.9) return 180
      return 0
    }
  }
  return 0
}

function wavProbe(bytes: Uint8Array): MediaProbeResult | null {
  if (bytes.length < 44) return null
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (tag !== 'RIFF') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const channels = view.getUint16(22, true)
  const sampleRate = view.getUint32(24, true)
  const bits = view.getUint16(34, true)
  const dataSize = Math.max(0, bytes.length - 44)
  const durationSec = sampleRate > 0 && channels > 0 && bits > 0
    ? dataSize / (sampleRate * channels * (bits / 8))
    : 0
  return {
    container: 'wav',
    durationSec,
    rotation: 0,
    tracks: [{
      kind: 'audio',
      codec: 'pcm',
      durationSec,
      sampleRate,
      channelCount: channels,
    }],
    videoSamples: [],
    audioSamples: [],
  }
}

function mp3Probe(bytes: Uint8Array): MediaProbeResult | null {
  if (bytes.length < 4) return null
  const id3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33
  const sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
  if (!id3 && !sync) return null
  return {
    container: 'mp3',
    durationSec: 0,
    rotation: 0,
    tracks: [{ kind: 'audio', codec: 'mp3', durationSec: 0 }],
    videoSamples: [],
    audioSamples: [],
  }
}

function frameRateFromSamples(samples: Array<{ timestampUs: number; durationUs: number }>): {
  frameRate: number
  variableFrameRate: boolean
} {
  if (samples.length < 2) return { frameRate: 0, variableFrameRate: false }
  const durations = samples.map((sample) => sample.durationUs).filter((value) => value > 0)
  const first = durations[0] ?? 0
  const variable = durations.some((value) => Math.abs(value - first) > 500)
  const avg = durations.reduce((sum, value) => sum + value, 0) / Math.max(1, durations.length)
  return { frameRate: avg > 0 ? 1_000_000 / avg : 0, variableFrameRate: variable }
}

export function probeMediaBytes(buffer: ArrayBuffer, mimeType = ''): MediaProbeResult {
  const bytes = new Uint8Array(buffer)
  const wav = wavProbe(bytes)
  if (wav) return wav
  const mp3 = mp3Probe(bytes)
  if (mp3 && !sniffContainer(bytes, mimeType)) return mp3

  const demuxed = demuxMedia(buffer, mimeType)
  const tracks: ProbeTrack[] = []
  const rotation = demuxed.container === 'mp4' ? rotationFromTkhd(bytes) : 0
  if (demuxed.video) {
    const timing = frameRateFromSamples(demuxed.video.samples)
    tracks.push({
      kind: 'video',
      codec: demuxed.video.codec,
      durationSec: demuxed.durationSec,
      width: demuxed.video.codedWidth,
      height: demuxed.video.codedHeight,
      frameRate: timing.frameRate,
      variableFrameRate: timing.variableFrameRate,
      rotation,
    })
  }
  if (demuxed.audio) {
    tracks.push({
      kind: 'audio',
      codec: demuxed.audio.codec,
      durationSec: demuxed.durationSec,
      sampleRate: demuxed.audio.sampleRate,
      channelCount: demuxed.audio.numberOfChannels,
    })
  }
  return {
    container: demuxed.container,
    durationSec: demuxed.durationSec,
    tracks,
    rotation,
    videoSamples: (demuxed.video?.samples ?? []).map((sample, index) => ({
      timestampUs: sample.timestampUs,
      durationUs: sample.durationUs,
      keyFrame: sample.keyFrame,
      offset: index,
      size: sample.data.byteLength,
    })),
    audioSamples: (demuxed.audio?.samples ?? []).map((sample, index) => ({
      timestampUs: sample.timestampUs,
      durationUs: sample.durationUs,
      keyFrame: sample.keyFrame,
      offset: index,
      size: sample.data.byteLength,
    })),
  }
}

export async function probeMediaBlob(blob: Blob, mimeType = blob.type): Promise<MediaProbeResult> {
  return probeMediaBytes(await blob.arrayBuffer(), mimeType)
}

export function samplesInRange(samples: ProbeSample[], startUs: number, endUs: number): ProbeSample[] {
  return samples.filter((sample) => sample.timestampUs + sample.durationUs > startUs && sample.timestampUs < endUs)
}

export function keyframeAtOrBefore(samples: ProbeSample[], timeUs: number): ProbeSample | null {
  let found: ProbeSample | null = null
  for (const sample of samples) {
    if (sample.timestampUs <= timeUs && sample.keyFrame) found = sample
    if (sample.timestampUs > timeUs) break
  }
  return found ?? samples[0] ?? null
}
