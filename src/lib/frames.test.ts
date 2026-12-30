import { describe, expect, it } from 'vitest'
import { minClipDuration, normalizeClipTimes, normalizeFrameRate, snapToFrame } from './frames'

describe('frame helpers', () => {
  it('snaps times to 24, 25, 30, 60 and 29.97 fps', () => {
    expect(snapToFrame(1.02, 24)).toBeCloseTo(1, 8)
    expect(snapToFrame(1.03, 25)).toBeCloseTo(1.04, 8)
    expect(snapToFrame(1 / 30 + 0.01, 30)).toBeCloseTo(1 / 30, 8)
    expect(snapToFrame(0.02, 60)).toBeCloseTo(1 / 60, 8)
    expect(snapToFrame(1, 29.97)).toBeCloseTo(Math.round(29.97) / 29.97, 8)
  })

  it('defaults unknown frame rates to 30', () => {
    expect(normalizeFrameRate(undefined)).toBe(30)
    expect(normalizeFrameRate(48)).toBe(30)
    expect(normalizeFrameRate(25)).toBe(25)
  })

  it('keeps the minimum clip duration at least one frame', () => {
    expect(minClipDuration(30)).toBe(0.1)
    expect(minClipDuration(5)).toBe(0.2)
  })

  it('normalises off-frame clip times', () => {
    const next = normalizeClipTimes({ start: 0.02, duration: 1.02, trimIn: 0.01, trimOut: 1.03 }, 30)
    expect(next.start).toBeCloseTo(1 / 30, 8)
    expect(next.duration).toBeCloseTo(31 / 30, 8)
    expect(next.trimOut - next.trimIn).toBeCloseTo(next.duration, 8)
  })
})
