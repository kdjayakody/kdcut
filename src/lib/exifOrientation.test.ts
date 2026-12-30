import { describe, expect, it } from 'vitest'
import { orientedSize, readExifOrientation } from './exifOrientation'

describe('exif orientation', () => {
  it('returns 1 when the file is not a JPEG', () => {
    expect(readExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1)
  })

  it('swaps size for orientations 5 to 8', () => {
    expect(orientedSize(100, 50, 6)).toEqual({ width: 50, height: 100 })
    expect(orientedSize(100, 50, 1)).toEqual({ width: 100, height: 50 })
  })
})
