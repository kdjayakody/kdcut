import { describe, expect, it } from 'vitest'
import { planSmartExport, rewriteCopiedTimestamp } from './smartExport'
import type { MediaAsset, TimelineClip, Track } from '../types'

const tracks: Track[] = [{ id: 'track_video', kind: 'video', name: 'V1' }]
const asset: MediaAsset = {
  id: 'asset_v1',
  name: 'clip.mp4',
  kind: 'video',
  mimeType: 'video/mp4',
  duration: 10,
  width: 1280,
  height: 720,
  objectUrl: 'blob:clip',
  size: 1000,
}

function clip(patch: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: 'clip_1',
    trackId: 'track_video',
    assetId: 'asset_v1',
    kind: 'video',
    name: 'clip.mp4',
    start: 0,
    duration: 8,
    trimIn: 1,
    trimOut: 9,
    volume: 1,
    opacity: 1,
    ...patch,
  }
}

describe('smart export', () => {
  it('copies unchanged whole groups of pictures from a trimmed clip', () => {
    const plan = planSmartExport({
      clips: [clip()],
      assets: [asset],
      tracks,
      startTime: 0,
      duration: 8,
      width: 1280,
      height: 720,
    })
    expect(plan.possible).toBe(true)
    expect(plan.segments.some((segment) => segment.mode === 'copy')).toBe(true)
    expect(plan.copyRatio).toBeGreaterThan(0)
  })

  it('falls back when sources are incompatible or overlays are present', () => {
    const mixed = planSmartExport({
      clips: [clip(), clip({ id: 'clip_2', assetId: 'asset_v2', start: 0, trackId: 'track_video_2' })],
      assets: [asset, { ...asset, id: 'asset_v2', mimeType: 'video/webm' }],
      tracks: [...tracks, { id: 'track_video_2', kind: 'video', name: 'V2' }],
      startTime: 0,
      duration: 8,
      width: 1280,
      height: 720,
    })
    expect(mixed.possible).toBe(false)
    expect(mixed.message).toMatch(/full render|incompatible|overlays/i)
  })

  it('rewrites copied timestamps so joined segments stay continuous', () => {
    expect(rewriteCopiedTimestamp(2_000_000, 1_000_000, 0)).toBe(1_000_000)
  })
})
