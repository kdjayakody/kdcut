import { sourceTimeForClip } from './transform'
import { AssetVideoDecoder } from './assetDecoder'
import { FrameCache, type FrameCacheStats } from './frameCache'
import type { MediaAsset, TimelineClip } from '../types'

export interface ScheduledFrame {
  clipId: string
  assetId: string
  sourceTime: number
  frame: VideoFrame
}

interface DecoderSlot {
  decoder: AssetVideoDecoder
  ready: Promise<boolean>
}

export class DecodeScheduler {
  private cache: FrameCache<VideoFrame>
  private decoders = new Map<string, DecoderSlot>()
  private inflight = new Map<string, Promise<VideoFrame | null>>()
  private generation = 0
  private decodeCount = 0

  constructor(budgetBytes?: number) {
    this.cache = new FrameCache<VideoFrame>(budgetBytes)
  }

  stats(): FrameCacheStats & { decodes: number; inflight: number } {
    return { ...this.cache.stats(), decodes: this.decodeCount, inflight: this.inflight.size }
  }

  cancelStale(): void {
    this.generation += 1
  }

  peekFrame(assetId: string, timeSec: number): VideoFrame | null {
    return this.cache.peek(assetId, Math.round(timeSec * 1_000_000))
  }

  async getFrame(asset: MediaAsset, timeSec: number): Promise<VideoFrame | null> {
    if (asset.kind !== 'video') return null
    const timeUs = Math.round(Math.max(0, timeSec) * 1_000_000)
    const cached = this.cache.nearest(asset.id, timeUs, 2_000)
    if (cached) return cached

    const key = FrameCache.key(asset.id, timeUs)
    const pending = this.inflight.get(key)
    if (pending) return pending

    const generation = this.generation
    const job = this.decode(asset, timeSec, timeUs, generation)
    this.inflight.set(key, job)
    try {
      return await job
    } finally {
      this.inflight.delete(key)
    }
  }

  async prepareTimeline(
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
  ): Promise<Map<string, VideoFrame>> {
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    const frames = new Map<string, VideoFrame>()
    const jobs: Array<Promise<void>> = []
    for (const clip of clips) {
      if (clip.kind !== 'video' || !clip.assetId) continue
      if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
      const asset = assetMap.get(clip.assetId)
      if (!asset) continue
      const sourceTime = sourceTimeForClip(clip, playhead)
      jobs.push((async () => {
        const frame = await this.getFrame(asset, sourceTime)
        if (frame) frames.set(clip.id, frame)
      })())
    }
    await Promise.all(jobs)
    return frames
  }

  prefetch(
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    frameRate: number,
    ahead = 4,
  ): void {
    const step = 1 / Math.max(1, frameRate)
    for (let i = 1; i <= ahead; i += 1) {
      void this.prepareTimeline(clips, assets, playhead + i * step)
    }
  }

  dispose(): void {
    this.cancelStale()
    for (const slot of this.decoders.values()) slot.decoder.close()
    this.decoders.clear()
    this.inflight.clear()
    this.cache.clear()
  }

  private async decode(
    asset: MediaAsset,
    timeSec: number,
    timeUs: number,
    generation: number,
  ): Promise<VideoFrame | null> {
    let slot = this.decoders.get(asset.id)
    if (!slot) {
      const decoder = new AssetVideoDecoder(asset)
      slot = { decoder, ready: decoder.open() }
      this.decoders.set(asset.id, slot)
    }
    const ready = await slot.ready
    if (!ready || generation !== this.generation) return null
    let decoded = null
    try {
      decoded = await slot.decoder.decodeAt(timeSec)
    } catch {
      return null
    }
    if (!decoded) return null
    if (generation !== this.generation) {
      decoded.frame.close()
      for (const extra of decoded.extras) extra.close()
      return null
    }
    this.decodeCount += 1
    for (const extra of decoded.extras) {
      this.cache.set(asset.id, extra.timestamp, extra)
    }
    this.cache.set(asset.id, decoded.timestampUs, decoded.frame)
    return this.cache.nearest(asset.id, timeUs, 2_000) ?? decoded.frame
  }
}

export const previewScheduler = new DecodeScheduler()
