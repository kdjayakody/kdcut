import { describe, expect, it } from 'vitest'
import { assetUsageCounts, clipsUsingAsset, unusedAssets } from './assetUsage'
import type { MediaAsset, TimelineClip } from '../types'

function clip(id: string, assetId?: string): TimelineClip {
  return {
    id,
    trackId: 'track_video',
    assetId,
    kind: 'video',
    name: id,
    start: 0,
    duration: 1,
    trimIn: 0,
    trimOut: 1,
    volume: 1,
    opacity: 1,
  }
}

function asset(id: string): MediaAsset {
  return { id, name: id, kind: 'video', mimeType: 'video/mp4', duration: 1, objectUrl: `blob:${id}`, size: 1 }
}

describe('asset usage', () => {
  it('counts clips that share a file and lists unused files', () => {
    const clips = [clip('a', 'one'), clip('b', 'one'), clip('c', 'two'), clip('text')]
    expect(assetUsageCounts(clips).get('one')).toBe(2)
    expect(assetUsageCounts(clips).get('two')).toBe(1)
    expect(clipsUsingAsset(clips, 'one').map((item) => item.id)).toEqual(['a', 'b'])
    expect(unusedAssets([asset('one'), asset('two'), asset('three')], clips).map((item) => item.id)).toEqual(['three'])
  })
})
