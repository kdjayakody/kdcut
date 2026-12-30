import { describe, expect, it } from 'vitest'
import { applyFallbackCommand } from './fallback'
import type { TimelineState } from './protocol'

const state: TimelineState = {
  clips: [
    {
      id: 'left',
      trackId: 'track_video',
      kind: 'video',
      name: 'left',
      start: 0,
      duration: 2,
      trimIn: 0,
      trimOut: 2,
      volume: 1,
      opacity: 1,
      keyframes: { opacity: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 1, easing: 'linear' }] },
    },
    {
      id: 'right',
      trackId: 'track_video',
      kind: 'video',
      name: 'right',
      start: 2,
      duration: 2,
      trimIn: 0,
      trimOut: 2,
      volume: 1,
      opacity: 1,
    },
  ],
  tracks: [],
  markers: [],
  transitions: [],
  playhead: 1,
}

describe('effect timeline commands', () => {
  it('splits keyframes and stores a transition', () => {
    const split = applyFallbackCommand(state, { v: 1, type: 'SplitClip', clipId: 'left', playhead: 1, newClipId: 'mid' })
    expect(split.ok).toBe(true)
    if (!split.ok) return
    expect(split.timeline.clips.find((clip) => clip.id === 'left')?.keyframes?.opacity?.at(-1)?.value).toBeCloseTo(0.5, 5)
    const added = applyFallbackCommand(state, {
      v: 1,
      type: 'AddTransition',
      transition: { id: 'tr', trackId: 'track_video', leftClipId: 'left', rightClipId: 'right', type: 'wipe', duration: 0.8 },
    })
    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(added.timeline.transitions?.[0]?.type).toBe('wipe')
    expect(added.timeline.transitions?.[0]?.duration).toBeLessThanOrEqual(2)
  })

  it('stores enhance, slow-motion and stabilize clip settings', () => {
    const updated = applyFallbackCommand(state, {
      v: 1,
      type: 'UpdateClip',
      clipId: 'left',
      patch: {
        enhanceScale: 2,
        slowMoMode: 'flow',
        stabilize: { enabled: true, strength: 0.6, crop: 0.08 },
        stabilizeCache: 'stabilize:left',
        multicamGroupId: 'group',
        multicamAngle: 2,
      },
      sourceDuration: 2,
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    const clip = updated.timeline.clips.find((item) => item.id === 'left')
    expect(clip?.enhanceScale).toBe(2)
    expect(clip?.slowMoMode).toBe('flow')
    expect(clip?.stabilize?.enabled).toBe(true)
    expect(clip?.multicamAngle).toBe(2)
  })
})
