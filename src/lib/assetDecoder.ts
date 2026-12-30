import { decoderSupports } from './codecSupport'
import { demuxMedia } from './demux/demuxMedia'
import { findSampleIndex, keyframeIndexAtOrBefore, type DemuxedMedia } from './demux/types'
import { loadMediaBlob } from './idb'
import type { MediaAsset } from '../types'

export interface DecodedVideoFrame {
  frame: VideoFrame
  timestampUs: number
  extras: VideoFrame[]
}

interface DecoderState {
  media: DemuxedMedia
}

const mediaCache = new Map<string, Promise<DemuxedMedia | null>>()

async function loadAssetBuffer(asset: MediaAsset): Promise<ArrayBuffer | null> {
  try {
    const stored = await loadMediaBlob(asset.id)
    if (stored?.blob) return stored.blob.arrayBuffer()
  } catch {
    // Fall through to the object URL.
  }
  try {
    const response = await fetch(asset.objectUrl)
    return await response.arrayBuffer()
  } catch {
    return null
  }
}

export async function loadDemuxedAsset(asset: MediaAsset): Promise<DemuxedMedia | null> {
  const cached = mediaCache.get(asset.id)
  if (cached) return cached
  const job = (async () => {
    if (asset.kind !== 'video' && asset.kind !== 'audio') return null
    const buffer = await loadAssetBuffer(asset)
    if (!buffer) return null
    try {
      return demuxMedia(buffer, asset.mimeType)
    } catch {
      return null
    }
  })()
  mediaCache.set(asset.id, job)
  return job
}

export function forgetDemuxedAsset(assetId: string): void {
  mediaCache.delete(assetId)
}

export class AssetVideoDecoder {
  private decoder: VideoDecoder | null = null
  private pending: VideoFrame[] = []
  private state: DecoderState | null = null
  private lastDecodedIndex = -1
  private needsKeyFrame = true
  private chain: Promise<unknown> = Promise.resolve()
  readonly asset: MediaAsset

  constructor(asset: MediaAsset) {
    this.asset = asset
  }

  async open(): Promise<boolean> {
    if (typeof VideoDecoder === 'undefined') return false
    const media = await loadDemuxedAsset(this.asset)
    if (!media?.video) return false
    const supported = await decoderSupports(media.video.codec, 'video')
    if (!supported) return false
    this.state = { media }
    return true
  }

  private configureDecoder(): VideoDecoder {
    const video = this.state?.media.video
    if (!video) throw new Error('Decoder is not open')
    if (this.decoder && this.decoder.state !== 'closed') {
      try {
        this.decoder.reset()
      } catch {
        this.decoder.close()
        this.decoder = null
      }
    }
    if (!this.decoder || this.decoder.state === 'closed') {
      this.decoder = new VideoDecoder({
        output: (frame) => {
          this.pending.push(frame)
        },
        error: () => {
          this.needsKeyFrame = true
          this.lastDecodedIndex = -1
        },
      })
    }
    const config: VideoDecoderConfig = {
      codec: video.codec,
      codedWidth: video.codedWidth || undefined,
      codedHeight: video.codedHeight || undefined,
    }
    if (video.description) config.description = video.description
    this.decoder.configure(config)
    this.lastDecodedIndex = -1
    this.needsKeyFrame = true
    return this.decoder
  }

  decodeAt(timeSec: number): Promise<DecodedVideoFrame | null> {
    const run = this.chain.then(() => this.decodeAtNow(timeSec), () => this.decodeAtNow(timeSec))
    this.chain = run.then(() => undefined, () => undefined)
    return run
  }

  private async decodeAtNow(timeSec: number): Promise<DecodedVideoFrame | null> {
    const video = this.state?.media.video
    if (!video || video.samples.length === 0) return null
    const timeUs = Math.max(0, Math.round(timeSec * 1_000_000))
    const targetIndex = findSampleIndex(video.samples, timeUs)
    if (targetIndex < 0) return null

    const decoder = this.decoder && this.decoder.state === 'configured' && !this.needsKeyFrame
      ? this.decoder
      : this.configureDecoder()

    const sequential = !this.needsKeyFrame
      && this.lastDecodedIndex >= 0
      && targetIndex >= this.lastDecodedIndex
      && targetIndex - this.lastDecodedIndex < 12
    const from = sequential
      ? this.lastDecodedIndex + 1
      : keyframeIndexAtOrBefore(video.samples, targetIndex)

    if (!sequential && from > 0 && !video.samples[from]?.keyFrame) {
      this.configureDecoder()
    }

    try {
      for (let i = from; i <= targetIndex; i += 1) {
        const sample = video.samples[i]
        const keyFrame = sample.keyFrame || (this.needsKeyFrame && i === from)
        decoder.decode(new EncodedVideoChunk({
          type: keyFrame ? 'key' : 'delta',
          timestamp: sample.timestampUs,
          duration: sample.durationUs,
          data: sample.data,
        }))
      }
      this.lastDecodedIndex = targetIndex
      await decoder.flush()
      this.needsKeyFrame = true
    } catch {
      this.needsKeyFrame = true
      this.lastDecodedIndex = -1
      for (const frame of this.pending) frame.close()
      this.pending = []
      return null
    }

    let chosen: VideoFrame | null = null
    const extras: VideoFrame[] = []
    for (const frame of this.pending) {
      if (!chosen || Math.abs(frame.timestamp - timeUs) < Math.abs(chosen.timestamp - timeUs)) {
        if (chosen) extras.push(chosen)
        chosen = frame
      } else {
        extras.push(frame)
      }
    }
    this.pending = []
    if (!chosen) {
      for (const frame of extras) frame.close()
      return null
    }
    return { frame: chosen, timestampUs: chosen.timestamp, extras }
  }

  close(): void {
    for (const frame of this.pending) frame.close()
    this.pending = []
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    this.decoder = null
  }
}
