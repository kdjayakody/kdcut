import { describe, expect, it } from 'vitest'
import { applyColorFilterToPixels, clipColorFilter, colorFilterActive } from './colorFilters'

describe('color filters', () => {
  it('leaves default clips unchanged and clamps out-of-range values', () => {
    expect(colorFilterActive(clipColorFilter({}))).toBe(false)
    expect(clipColorFilter({ brightness: 4, contrast: -1, saturation: 9, grayscale: 2 })).toEqual({
      brightness: 1,
      contrast: 0,
      saturation: 2,
      grayscale: 1,
    })
  })

  it('turns a mid-gray pixel toward black when brightness drops', () => {
    const pixels = new Uint8ClampedArray([128, 128, 128, 255])
    applyColorFilterToPixels(pixels, { brightness: -0.5, contrast: 1, saturation: 1, grayscale: 0 })
    expect(pixels[0]).toBeLessThan(128)
    expect(pixels[1]).toBe(pixels[0])
  })

  it('desaturates a red pixel when grayscale is 1', () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 255])
    applyColorFilterToPixels(pixels, { brightness: 0, contrast: 1, saturation: 1, grayscale: 1 })
    expect(pixels[0]).toBe(pixels[1])
    expect(pixels[1]).toBe(pixels[2])
  })
})
