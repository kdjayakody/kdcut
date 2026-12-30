import { describe, expect, it } from 'vitest'
import { detectWasmSimd, mixPcmScalar, yuvToRgbScalar } from './simdAudio'

describe('SIMD helpers', () => {
  it('mixes PCM the same way a SIMD kernel would', () => {
    const mixed = mixPcmScalar(new Float32Array([0.5, -0.25]), new Float32Array([0.25, 0.25]), 1, 0.5)
    expect(mixed[0]).toBeCloseTo(0.625)
    expect(mixed[1]).toBeCloseTo(-0.125)
  })

  it('converts a neutral YUV sample to grey RGB', () => {
    expect(yuvToRgbScalar(128, 128, 128)).toEqual([128, 128, 128])
  })

  it('reports SIMD support without throwing', () => {
    expect(typeof detectWasmSimd()).toBe('boolean')
  })
})
