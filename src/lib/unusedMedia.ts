import type { MediaAsset, TimelineClip } from '../types'

export function assetUsageCount(assetId: string, clips: TimelineClip[]): number {
  return clips.filter((clip) => clip.assetId === assetId).length
}

export function unusedAssets(assets: MediaAsset[], clips: TimelineClip[]): MediaAsset[] {
  const used = new Set(clips.map((clip) => clip.assetId).filter((id): id is string => Boolean(id)))
  return assets.filter((asset) => !used.has(asset.id))
}

export function unusedAssetIds(assets: Array<{ id: string }>, clips: Array<{ assetId?: string }>): string[] {
  const used = new Set(clips.map((clip) => clip.assetId).filter((id): id is string => Boolean(id)))
  return assets.filter((asset) => !used.has(asset.id)).map((asset) => asset.id)
}
