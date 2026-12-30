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
})
