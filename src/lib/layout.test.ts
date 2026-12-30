import { describe, expect, it } from 'vitest'
import { layoutModeForSize, markerLeftPx, maxTimelineZoom, pinchZoom, sliderToZoom, timelineWheelScrollDelta, trackLabelText, trackLabelWidth, zoomScrollLeft, zoomToSlider } from './layout'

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

describe('maxTimelineZoom', () => {
  it('allows at least 20 px per frame at 30 fps', () => {
    expect(maxTimelineZoom(30) / 30).toBeGreaterThanOrEqual(20)
    expect(maxTimelineZoom(30)).toBe(720)
  })

  it('maps the logarithmic slider back to the same zoom', () => {
    const min = 20
    const max = maxTimelineZoom()
    expect(sliderToZoom(zoomToSlider(80, min, max), min, max)).toBeCloseTo(80, 5)
    expect(sliderToZoom(1, min, max)).toBeCloseTo(max, 5)
  })
})

describe('pinchZoom', () => {
  it('scales timeline zoom with pinch distance and clamps to the allowed range', () => {
    expect(pinchZoom(100, 150, 80, 20, 240)).toBe(120)
    expect(pinchZoom(100, 10, 80, 20, 240)).toBe(20)
    expect(pinchZoom(100, 400, 80, 20, 240)).toBe(240)
  })
})

describe('zoomScrollLeft', () => {
  it('keeps the time at a visible pointer or playhead fixed in both directions', () => {
    expect(zoomScrollLeft(10, 80, 100, 320, 1052)).toBe(520)
    expect(zoomScrollLeft(10, 100, 80, 520, 1052)).toBe(320)
  })

  it('uses the actual clamped zoom, including fractional values', () => {
    expect(zoomScrollLeft(2.5, 220, 240, 180, 800)).toBe(230)
    expect(zoomScrollLeft(24, 10, 8.5, 100, 800)).toBe(64)
  })

  it('centers an offscreen playhead on either side', () => {
    expect(zoomScrollLeft(8, 80, 100, 1800, 1000)).toBe(300)
    expect(zoomScrollLeft(20, 80, 100, 0, 1000)).toBe(1500)
  })

  it('never scrolls before the start of the timeline', () => {
    expect(zoomScrollLeft(2, 100, 80, 0, 1000)).toBe(0)
  })
})

describe('trackLabelWidth', () => {
  it('narrows track labels on phones so clips stay reachable', () => {
    expect(trackLabelWidth('phone')).toBe(92)
    expect(trackLabelWidth('tablet')).toBe(168)
    expect(trackLabelWidth('desktop')).toBe(196)
  })

  it('shortens track names on phones', () => {
    expect(trackLabelText('V1  Video / Image', 'phone')).toBe('V1')
    expect(trackLabelText('V1  Video / Image', 'desktop')).toBe('V1  Video / Image')
  })
})

describe('timelineWheelScrollDelta', () => {
  const base = {
    deltaX: 0,
    deltaY: 120,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    scrollHeight: 200,
    clientHeight: 200,
    scrollWidth: 1600,
    clientWidth: 800,
  }

  it('converts plain vertical wheel deltas into horizontal scroll when tracks fit vertically', () => {
    expect(timelineWheelScrollDelta(base)).toBe(120)
    expect(timelineWheelScrollDelta({ ...base, deltaY: -80 })).toBe(-80)
  })

  it('respects line and page delta modes', () => {
    expect(timelineWheelScrollDelta({ ...base, deltaMode: 1, deltaY: 3 })).toBe(120)
    expect(timelineWheelScrollDelta({ ...base, deltaMode: 2, deltaY: 1 })).toBe(800)
  })

  it('keeps native vertical scrolling when tracks overflow vertically unless Shift is held', () => {
    const overflowing = { ...base, scrollHeight: 420, clientHeight: 200 }
    expect(timelineWheelScrollDelta(overflowing)).toBeNull()
    expect(timelineWheelScrollDelta({ ...overflowing, shiftKey: true })).toBe(120)
  })

  it('keeps a marker at time 0 to the right of the track header', () => {
    expect(markerLeftPx(0, 26.6, 92, 18)).toBe(92)
    expect(markerLeftPx(2, 80, 196, 80)).toBe(196 + 160 - 40)
  })

  it('leaves zoom, trackpad horizontal scroll, and non-overflowing timelines untouched', () => {
    expect(timelineWheelScrollDelta({ ...base, ctrlKey: true })).toBeNull()
    expect(timelineWheelScrollDelta({ ...base, metaKey: true })).toBeNull()
    expect(timelineWheelScrollDelta({ ...base, altKey: true })).toBeNull()
    expect(timelineWheelScrollDelta({ ...base, deltaX: 25 })).toBeNull()
    expect(timelineWheelScrollDelta({ ...base, deltaY: 0 })).toBeNull()
    expect(timelineWheelScrollDelta({ ...base, scrollWidth: 800, clientWidth: 800 })).toBeNull()
  })
})
