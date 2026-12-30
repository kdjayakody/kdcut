import { describe, expect, it } from 'vitest'
import { contrastRatio, meetsWcagAa, parseHexColor } from './contrast'

describe('contrast', () => {
  it('parses short and long hex colours', () => {
    expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255 })
    expect(parseHexColor('191919')).toEqual({ r: 25, g: 25, b: 25 })
  })

  it('rates black on white as 21:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(meetsWcagAa('#000000', '#ffffff')).toBe(true)
    expect(meetsWcagAa('#777777', '#888888')).toBe(false)
  })
})
