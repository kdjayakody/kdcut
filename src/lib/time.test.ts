import { describe, expect, it } from 'vitest'
import { clamp, formatDuration, formatTimecode, snapTime } from './time'

describe('time helpers', () => {
  it('clamps values to [min, max]', () => {
    expect(clamp(-5, 0, 10)).toBe(0)
    expect(clamp(15, 0, 10)).toBe(10)
    expect(clamp(4, 0, 10)).toBe(4)
  })

  it('formats timecodes at 30 fps', () => {
    expect(formatTimecode(0)).toBe('00:00:00:00')
    expect(formatTimecode(65.5)).toBe('00:01:05:15')
    expect(formatTimecode(-2)).toBe('00:00:00:00')
  })

  it('formats durations as m:ss.d', () => {
    expect(formatDuration(0)).toBe('0:00.0')
    expect(formatDuration(72.34)).toBe('1:12.3')
  })

  it('snaps time to the requested step', () => {
    expect(snapTime(1.236, 0.01)).toBeCloseTo(1.24, 5)
    expect(snapTime(1.234, 0.01)).toBeCloseTo(1.23, 5)
  })
})
