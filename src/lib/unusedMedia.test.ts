import { describe, expect, it } from 'vitest'
import { unusedAssetIds, unusedAssets, assetUsageCount } from './unusedMedia'
import type { MediaAsset, TimelineClip } from '../types'

const assets: MediaAsset[] = [
  { id: 'a', name: 'a.mp4', kind: 'video', mimeType: 'video/mp4', duration: 2, objectUrl: '', size: 10 },
  { id: 'b', name: 'b.mp4', kind: 'video', mimeType: 'video/mp4', duration: 2, objectUrl: '', size: 10 },
]

const clips: TimelineClip[] = [
  { id: 'c', trackId: 't', assetId: 'a', kind: 'video', name: 'a', start: 0, duration: 2, trimIn: 0, trimOut: 2, volume: 1, opacity: 1 },
]

describe('unused media', () => {
  it('counts timeline uses and selects only unreferenced assets', () => {
    expect(assetUsageCount('a', clips)).toBe(1)
    expect(assetUsageCount('b', clips)).toBe(0)
    expect(unusedAssets(assets, clips).map((asset) => asset.id)).toEqual(['b'])
    expect(unusedAssetIds(assets, clips)).toEqual(['b'])
  })
})
