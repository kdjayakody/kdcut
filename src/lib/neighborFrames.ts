import { clipSlowMoMode, neighborTimes, type NeighborFrames } from './clipVisualFx'
import { sourceTimeForClip } from './transform'
import type { DecodeScheduler } from './decodeScheduler'
import type { MediaAsset, TimelineClip } from '../types'

export async function collectNeighborFrames(
  scheduler: DecodeScheduler,
  clips: TimelineClip[],
  assets: MediaAsset[],
  playhead: number,
  frameRate: number,
): Promise<Map<string, NeighborFrames>> {
  const neighbors = new Map<string, NeighborFrames>()
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  for (const clip of clips) {
    if (clip.kind !== 'video' || !clip.assetId) continue
    if (clipSlowMoMode(clip) === 'sample') continue
    if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
    const asset = assetMap.get(clip.assetId)
    if (!asset) continue
    const sourceTime = sourceTimeForClip(clip, playhead)
    const sample = neighborTimes(sourceTime, frameRate)
    const next = await scheduler.getFrame(asset, sample.t1)
    if (next) neighbors.set(clip.id, { next, frac: sample.frac })
  }
  return neighbors
}
