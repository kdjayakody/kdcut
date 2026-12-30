import { describe, expect, it } from 'vitest'
import { applyFallbackCommand, queryFallback } from './fallback'
import type { TimelineState } from './protocol'

const state: TimelineState = {
  clips: [
    {
      id: 'c1',
      trackId: 'track_video',
      assetId: 'a1',
      kind: 'video',
      name: 'clip',
      start: 0,
      duration: 4,
      trimIn: 0,
      trimOut: 4,
      volume: 1,
      opacity: 1,
      animIn: 'fade-in',
      animDuration: 0.5,
    },
  ],
  tracks: [{ id: 'track_video', kind: 'video', name: 'V1' }],
  markers: [],
  playhead: 0,
}

describe('range delete and animation query', () => {
  it('ripple deletes a range and closes the gap', () => {
    const result = applyFallbackCommand(state, { v: 1, type: 'RippleDeleteRange', start: 1, end: 2 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips.reduce((sum, clip) => sum + clip.duration, 0)).toBeCloseTo(3)
  })

  it('evaluates clip animation through the fallback query', () => {
    const result = queryFallback(state, { v: 1, type: 'EvaluateClipAnimation', clipId: 'c1', time: 0 })
    expect(result.ok).toBe(true)
    if (!result.ok || !('sample' in result)) return
    expect(result.sample?.opacity).toBeLessThan(0.05)
  })
})
