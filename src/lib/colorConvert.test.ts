import { describe, expect, it } from 'vitest'
import { exportColorTags, toneMapRgba, transferFromVideoColorSpace } from './colorConvert'

describe('HDR colour conversion', () => {
  it('leaves SDR BT.709 pixels unchanged', () => {
    const data = new Uint8ClampedArray([32, 64, 96, 255, 200, 10, 10, 255])
    const copy = new Uint8ClampedArray(data)
    toneMapRgba(data, 'bt709')
    expect([...data]).toEqual([...copy])
  })

  it('tone-maps HLG so midtones are not left washed out', () => {
    const data = new Uint8ClampedArray([180, 180, 180, 255])
    toneMapRgba(data, 'hlg')
    expect(data[0]).toBeLessThan(180)
    expect(data[0]).toBeGreaterThan(20)
  })

  it('reads HLG and PQ from VideoFrame colour space metadata', () => {
    expect(transferFromVideoColorSpace({ transfer: 'hlg' })).toBe('hlg')
    expect(transferFromVideoColorSpace({ transfer: 'pq' })).toBe('pq')
    expect(transferFromVideoColorSpace({ transfer: 'bt709' })).toBe('bt709')
  })

  it('writes SDR colour tags after HDR is tone-mapped for export', () => {
    expect(exportColorTags('hlg')).toEqual({
      primaries: 'bt709',
      transfer: 'bt709',
      matrix: 'bt709',
      fullRange: false,
    })
  })
})
