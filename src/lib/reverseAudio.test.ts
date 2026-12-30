import { describe, expect, it } from 'vitest'
import { reverseChannelData, reversedBufferOffset } from './reverseAudio'

describe('reverse audio helpers', () => {
  it('reverses sample order so the last sample plays first', () => {
    const reversed = reverseChannelData(Float32Array.from([0.1, 0.2, 0.3, 0.4]))
    expect(Array.from(reversed)).toEqual([
      Math.fround(0.4),
      Math.fround(0.3),
      Math.fround(0.2),
      Math.fround(0.1),
    ])
  })

  it('maps a forward source time onto the reversed buffer', () => {
    expect(reversedBufferOffset(5, 5)).toBe(0)
    expect(reversedBufferOffset(5, 4)).toBe(1)
    expect(reversedBufferOffset(5, 0)).toBe(5)
    expect(reversedBufferOffset(5, 9)).toBe(0)
  })

  it('reverses a rising chirp so frequency falls over time', () => {
    const sampleRate = 48000
    const seconds = 1
    const input = new Float32Array(sampleRate * seconds)
    for (let i = 0; i < input.length; i += 1) {
      const t = i / sampleRate
      const freq = 200 + 600 * t
      input[i] = Math.sin(2 * Math.PI * freq * t)
    }
    const reversed = reverseChannelData(input)
    const estimate = (data: Float32Array) => {
      let crossings = 0
      for (let i = 1; i < data.length; i += 1) {
        if ((data[i - 1] < 0) !== (data[i] < 0)) crossings += 1
      }
      return crossings / 2 / (data.length / sampleRate)
    }
    const half = Math.floor(reversed.length / 2)
    const first = estimate(reversed.subarray(0, half))
    const second = estimate(reversed.subarray(half))
    expect(first).toBeGreaterThan(second + 80)
  })
})
