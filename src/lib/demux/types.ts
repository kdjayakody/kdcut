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
  let low = 0
  let high = samples.length - 1
  let best = 0
  while (low <= high) {
    const mid = (low + high) >> 1
    if (samples[mid].timestampUs <= timeUs) {
      best = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return best
}

export function keyframeIndexAtOrBefore(samples: DemuxSample[], index: number): number {
  for (let i = Math.max(0, index); i >= 0; i -= 1) {
    if (samples[i]?.keyFrame) return i
  }
  return 0
}
