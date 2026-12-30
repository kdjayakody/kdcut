import { describe, expect, it } from 'vitest'
import { peaksFromChannel, slicePeaks } from './waveform'

describe('waveform peaks', () => {
  it('records the loudest sample in each bucket', () => {
    const peaks = peaksFromChannel(Float32Array.from([0, 0.2, -0.8, 0.1, 0.4, -0.1]), 3)
    expect(peaks[0]).toBeCloseTo(0.2)
    expect(peaks[1]).toBeCloseTo(0.8)
    expect(peaks[2]).toBeCloseTo(0.4)
  })

  it('slices peaks to the clip trim range', () => {
    const peaks = Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5])
    const sliced = slicePeaks(peaks, 1, 3, 5)
    expect(Array.from(sliced)).toEqual([
      Math.fround(0.2),
      Math.fround(0.3),
    ])
  })
})
