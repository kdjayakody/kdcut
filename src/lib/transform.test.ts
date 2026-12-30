import { describe, expect, it } from 'vitest'
import { clipCrop, fittedRect, sourceTimeForClip } from './transform'
import type { TimelineClip } from '../types'

const clip: TimelineClip = {
  id: 'c', trackId: 'v', kind: 'video', name: 'c', start: 1, duration: 4,
  trimIn: 2, trimOut: 6, volume: 1, opacity: 1,
}

describe('clip transform helpers', () => {
  it('fits and fills a source into the canvas', () => {
    expect(fittedRect(1920, 1080, 1280, 720, 'fit')).toEqual({ x: 0, y: 0, w: 1280, h: 720 })
    const filled = fittedRect(1000, 1000, 1280, 720, 'fill')
    expect(filled.w).toBeGreaterThan(1280 - 1e-6)
    expect(filled.h).toBeCloseTo(1280, 5)
  })

  it('clamps crop rectangles', () => {
    expect(clipCrop({ ...clip, crop: { x: -1, y: 0.2, w: 2, h: 0.5 } })).toEqual({
      x: 0, y: 0.2, w: 1, h: 0.5,
    })
  })

  it('maps reversed clips backwards through the source', () => {
    expect(sourceTimeForClip(clip, 1)).toBe(2)
    expect(sourceTimeForClip({ ...clip, reversed: true }, 1)).toBe(6)
    expect(sourceTimeForClip({ ...clip, reversed: true }, 3)).toBe(4)
    expect(sourceTimeForClip({ ...clip, speed: 2 }, 2)).toBe(clip.trimIn + 2)
  })
})
