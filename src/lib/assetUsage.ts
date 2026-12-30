import type { MediaAsset, TimelineClip } from '../types'

/** How many timeline clips use each imported file. */
export function assetUsageCounts(clips: TimelineClip[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const clip of clips) {
    if (!clip.assetId) continue
    counts.set(clip.assetId, (counts.get(clip.assetId) ?? 0) + 1)
  }
  return counts
}

export function clipsUsingAsset(clips: TimelineClip[], assetId: string): TimelineClip[] {
  return clips.filter((clip) => clip.assetId === assetId)
}

export function unusedAssets(assets: MediaAsset[], clips: TimelineClip[]): MediaAsset[] {
  const used = assetUsageCounts(clips)
  return assets.filter((asset) => (used.get(asset.id) ?? 0) === 0)
}
