import { describe, expect, it } from 'vitest'
import { layoutModeForSize, pinchZoom, trackLabelText, trackLabelWidth } from './layout'

describe('layoutModeForSize', () => {
  it('uses the phone studio on small portrait screens', () => {
    expect(layoutModeForSize(320, 568)).toBe('phone')
    expect(layoutModeForSize(375, 812)).toBe('phone')
    expect(layoutModeForSize(430, 932)).toBe('phone')
  })

  it('uses the phone studio on short landscape phones', () => {
    expect(layoutModeForSize(844, 390)).toBe('phone')
    expect(layoutModeForSize(667, 375)).toBe('phone')
  })

  it('uses the tablet studio on mid-size screens', () => {
    expect(layoutModeForSize(768, 1024)).toBe('tablet')
    expect(layoutModeForSize(900, 700)).toBe('tablet')
  })

  it('keeps the desktop studio on wide windows', () => {
    expect(layoutModeForSize(1024, 768)).toBe('desktop')
    expect(layoutModeForSize(1265, 600)).toBe('desktop')
    expect(layoutModeForSize(1440, 900)).toBe('desktop')
  })
})

describe('pinchZoom', () => {
  it('scales timeline zoom with pinch distance and clamps to the allowed range', () => {
    expect(pinchZoom(100, 150, 80, 20, 240)).toBe(120)
    expect(pinchZoom(100, 10, 80, 20, 240)).toBe(20)
    expect(pinchZoom(100, 400, 80, 20, 240)).toBe(240)
  })
})

describe('trackLabelWidth', () => {
  it('narrows track labels on phones so clips stay reachable', () => {
    expect(trackLabelWidth('phone')).toBe(52)
    expect(trackLabelWidth('tablet')).toBe(112)
    expect(trackLabelWidth('desktop')).toBe(148)
  })

  it('shortens track names on phones', () => {
    expect(trackLabelText('V1  Video / Image', 'phone')).toBe('V1')
    expect(trackLabelText('V1  Video / Image', 'desktop')).toBe('V1  Video / Image')
  })
})
