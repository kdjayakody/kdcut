import { describe, expect, it } from 'vitest'
import { clipDeinterlace, combingScore, deinterlaceBlend, deinterlaceBob } from './deinterlace'

function interlacedFrame(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    const value = y % 2 === 0 ? 20 : 220
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      data[i] = value
      data[i + 1] = value
      data[i + 2] = value
      data[i + 3] = 255
    }
  }
  return data
}

describe('deinterlace', () => {
  it('reduces combing on an interlaced test frame', () => {
    const width = 8
    const height = 8
    const before = interlacedFrame(width, height)
    const after = new Uint8ClampedArray(before)
    deinterlaceBlend(after, width, height)
    expect(combingScore(after, width, height)).toBeLessThan(combingScore(before, width, height))
  })

  it('bob interpolates the missing field', () => {
    const width = 4
    const height = 4
    const data = interlacedFrame(width, height)
    deinterlaceBob(data, width, height, 0)
    expect(data[(1 * width + 0) * 4]).toBe(20)
  })

  it('leaves progressive clips unchanged when deinterlace is off', () => {
    expect(clipDeinterlace({})).toBe('off')
    expect(clipDeinterlace({ deinterlace: 'blend' })).toBe('blend')
  })
})
