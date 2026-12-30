import { describe, expect, it } from 'vitest'
import { lufsFromRms, meterFromChannels, peakFromTimeDomain } from './meters'

describe('audio meters', () => {
  it('reads peak and flags clipping', () => {
    expect(peakFromTimeDomain(Float32Array.from([0.1, -0.4, 0.2]))).toBeCloseTo(0.4)
    const reading = meterFromChannels(
      Float32Array.from([1, 0]),
      Float32Array.from([0.2, -0.2]),
    )
    expect(reading.clipped).toBe(true)
    expect(reading.peakR).toBeCloseTo(0.2)
  })

  it('maps silence to negative infinity LUFS', () => {
    expect(lufsFromRms(0)).toBe(Number.NEGATIVE_INFINITY)
    expect(lufsFromRms(1)).toBeCloseTo(-0.691)
  })
})
