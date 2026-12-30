import { describe, expect, it } from 'vitest'
import { timeStretchChannels } from './timeStretch'

const SAMPLE_RATE = 48000

function tone(freq: number, seconds: number): Float32Array {
  const data = new Float32Array(Math.round(SAMPLE_RATE * seconds))
  for (let i = 0; i < data.length; i += 1) data[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE)
  return data
}

function estimateFrequency(data: Float32Array): number {
  let crossings = 0
  for (let i = 1; i < data.length; i += 1) {
    if ((data[i - 1] < 0) !== (data[i] < 0)) crossings += 1
  }
  return crossings / 2 / (data.length / SAMPLE_RATE)
}

function peak(data: Float32Array): number {
  let max = 0
  for (let i = Math.round(data.length * 0.1); i < Math.round(data.length * 0.9); i += 1) max = Math.max(max, Math.abs(data[i]))
  return max
}

describe('timeStretchChannels', () => {
  it.each([2, 0.5, 4, 0.25])('changes duration by 1/%s while keeping a 440 Hz tone at 440 Hz', (speed) => {
    const input = tone(440, 3)
    const [output] = timeStretchChannels([input], speed)
    expect(output.length / input.length).toBeCloseTo(1 / speed, 2)
    expect(estimateFrequency(output)).toBeGreaterThan(430)
    expect(estimateFrequency(output)).toBeLessThan(450)
    expect(peak(output)).toBeGreaterThan(0.35)
    expect(peak(output)).toBeLessThan(0.65)
  })

  it('keeps stereo channels aligned and leaves speed 1 unchanged', () => {
    const left = tone(440, 1)
    const right = tone(440, 1)
    const output = timeStretchChannels([left, right], 1)
    expect(output).toHaveLength(2)
    expect(Array.from(output[0])).toEqual(Array.from(left))
    const stretched = timeStretchChannels([left, right], 2)
    expect(stretched[0].length).toBe(stretched[1].length)
    expect(Array.from(stretched[0])).toEqual(Array.from(stretched[1]))
  })
})
