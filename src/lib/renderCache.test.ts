import { describe, expect, it } from 'vitest'
import {
  evictLeastRecentlyUsed,
  invalidateChangedSegments,
  planRenderSegments,
  segmentContentKey,
} from './renderCache'
import type { TimelineClip, Track } from '../types'

const tracks: Track[] = [{ id: 'track_video', kind: 'video', name: 'V1' }]

function clip(id: string, start: number, duration: number): TimelineClip {
  return {
    id,
    trackId: 'track_video',
    kind: 'video',
    name: id,
    start,
    duration,
    trimIn: 0,
    trimOut: duration,
    volume: 1,
    opacity: 1,
  }
}

describe('render cache', () => {
  it('changes only the segments touched by one clip edit', () => {
    const before = planRenderSegments([clip('a', 0, 3)], tracks, 0, 3)
    const after = planRenderSegments([clip('a', 0, 3), clip('b', 2, 1)], tracks, 0, 3)
    const changed = invalidateChangedSegments(before, after)
    expect(changed.length).toBeGreaterThan(0)
    expect(changed.length).toBeLessThan(after.length)
    expect(segmentContentKey([clip('a', 0, 3)], tracks, 0, 1)).toBe(before[0]?.key)
  })

  it('evicts least recently used segments when the disk limit is exceeded', () => {
    const result = evictLeastRecentlyUsed([
      { key: 'old', bytes: 80, lastUsed: 1 },
      { key: 'new', bytes: 80, lastUsed: 5 },
    ], 100)
    expect(result.remove.map((entry) => entry.key)).toEqual(['old'])
    expect(result.keep.map((entry) => entry.key)).toEqual(['new'])
  })
})
