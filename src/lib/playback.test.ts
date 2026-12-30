import { describe, expect, it } from 'vitest'
import { advancePlayhead, stepPreviewRate } from './playback'

describe('advancePlayhead', () => {
  it('stops at the end when loop is off', () => {
    expect(advancePlayhead({
      playhead: 4.95,
      dt: 0.1,
      rate: 1,
      duration: 5,
      loop: false,
    })).toEqual({ playhead: 5, playing: false, rate: 1 })
  })

  it('restarts from the beginning when loop is on', () => {
    const next = advancePlayhead({
      playhead: 4.95,
      dt: 0.1,
      rate: 1,
      duration: 5,
      loop: true,
    })
    expect(next.playing).toBe(true)
    expect(next.playhead).toBeCloseTo(0.05, 5)
    expect(next.rate).toBe(1)
  })
})

describe('stepPreviewRate', () => {
  it('steps through the preview rates and clamps at the ends', () => {
    expect(stepPreviewRate(1, 1)).toBe(1.5)
    expect(stepPreviewRate(1, -1)).toBe(0.5)
    expect(stepPreviewRate(2, 1)).toBe(2)
    expect(stepPreviewRate(0.25, -1)).toBe(0.25)
  })
})
