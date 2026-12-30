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
    expect(next.start + next.duration).toBeCloseTo(31 / 30, 8)
    expect(next.trimOut - next.trimIn).toBeCloseTo(next.duration, 8)
  })

  it('keeps the two sides of a cut adjacent after frame normalisation', () => {
    const left = normalizeClipTimes({ start: 0, duration: 10.89, trimIn: 0, trimOut: 10.89 }, 30)
    const right = normalizeClipTimes({ start: 10.89, duration: 2.11, trimIn: 10.89, trimOut: 13 }, 30)
    expect(left.start + left.duration).toBeCloseTo(right.start, 8)
    expect(right.start).toBeCloseTo(Math.round(10.89 * 30) / 30, 8)
  })

  it('keeps a 29.97 fps cut adjacent after reload rounding', () => {
    const cut = 10.89
    const left = normalizeClipTimes({ start: 1.01, duration: cut - 1.01, trimIn: 0, trimOut: cut - 1.01 }, 29.97)
    const right = normalizeClipTimes({ start: cut, duration: 3, trimIn: cut, trimOut: cut + 3 }, 29.97)
    expect(left.start + left.duration).toBeCloseTo(right.start, 8)
  })
})
