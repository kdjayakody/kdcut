import type { MediaAsset, TimelineClip } from '../types'

export function clipDisplayName(clip: TimelineClip, assets: MediaAsset[] = []): string {
  const custom = clip.name?.trim()
  if (custom) return custom
  if (clip.kind === 'text') {
    const line = clip.text?.trim().split('\n')[0]
    if (line) return line
  }
  const asset = clip.assetId ? assets.find((item) => item.id === clip.assetId) : undefined
  return asset?.name?.trim() || (clip.kind === 'text' ? 'Text' : 'Clip')
}

export const TRACK_HEIGHTS = {
  small: 36,
  medium: 56,
  large: 88,
  collapsed: 22,
} as const

export function trackRowHeight(track: { height?: number; collapsed?: boolean }): number {
  if (track.collapsed) return TRACK_HEIGHTS.collapsed
  if (typeof track.height === 'number' && Number.isFinite(track.height)) {
    return Math.min(120, Math.max(28, track.height))
  }
  return TRACK_HEIGHTS.medium
}

export function nextTrackHeight(current: number): number {
  if (current < 46) return TRACK_HEIGHTS.medium
  if (current < 72) return TRACK_HEIGHTS.large
  return TRACK_HEIGHTS.small
}
