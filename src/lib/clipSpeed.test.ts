import { describe, expect, it } from 'vitest'
import { applyFallbackCommand } from '../engine/fallback'
import type { TimelineState } from '../engine/protocol'
import { clipPreservePitch, clipSpeed } from './clipSpeed'
import { sourceTimeForClip } from './transform'

const state: TimelineState = {
  clips: [{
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
  }],
  tracks: [{ id: 'track_video', kind: 'video', name: 'V1' }],
  markers: [],
  playhead: 0,
}

describe('clip speed', () => {
  it('defaults to natural pitch at 1x', () => {
    expect(clipSpeed({})).toBe(1)
    expect(clipPreservePitch({})).toBe(true)
    expect(clipPreservePitch({ preservePitch: false })).toBe(false)
  })

  it('shortens the clip and keeps the source span when speed doubles', () => {
    const result = applyFallbackCommand(state, {
      v: 1,
      type: 'UpdateClip',
      clipId: 'c1',
      patch: { speed: 2 },
      sourceDuration: 4,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips[0]).toMatchObject({ speed: 2, duration: 2, trimIn: 0, trimOut: 4 })
    expect(sourceTimeForClip(result.timeline.clips[0], 1)).toBe(2)
  })
})
