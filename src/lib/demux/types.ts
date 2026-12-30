export interface DemuxSample {
  timestampUs: number
  durationUs: number
  keyFrame: boolean
  data: Uint8Array
}

export interface DemuxVideoTrack {
  id: number
  codec: string
  codedWidth: number
  codedHeight: number
  description?: Uint8Array
  samples: DemuxSample[]
}

export interface DemuxAudioTrack {
  id: number
  codec: string
  sampleRate: number
  numberOfChannels: number
  description?: Uint8Array
  samples: DemuxSample[]
}

export interface DemuxedMedia {
  container: 'mp4' | 'webm'
  durationSec: number
  video: DemuxVideoTrack | null
  audio: DemuxAudioTrack | null
}

export function findSampleIndex(samples: DemuxSample[], timeUs: number): number {
  if (samples.length === 0) return -1
  // MP4 samples stay in decode order, which differs from presentation order when the stream has B-frames.
  let best = -1
  let earliest = 0
  for (let i = 0; i < samples.length; i += 1) {
    const ts = samples[i].timestampUs
    if (ts < samples[earliest].timestampUs) earliest = i
    if (ts <= timeUs && (best < 0 || ts > samples[best].timestampUs)) best = i
  }
  return best >= 0 ? best : earliest
}

export function keyframeIndexAtOrBefore(samples: DemuxSample[], index: number): number {
  for (let i = Math.max(0, index); i >= 0; i -= 1) {
    if (samples[i]?.keyFrame) return i
  }
  return 0
}
