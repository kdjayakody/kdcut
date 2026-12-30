import { describe, expect, it } from 'vitest'
import { applyClipAttributes, copyClipAttributes } from './clipAttrs'
import type { TimelineClip } from '../types'

const video: TimelineClip = {
  id: 'v', trackId: 'track_video', kind: 'video', name: 'v', start: 0, duration: 2,
  trimIn: 0, trimOut: 2, volume: 0.4, opacity: 0.8, fadeIn: 1, fadeOut: 0.2, scale: 0.4,
}

const text: TimelineClip = {
  id: 't', trackId: 'track_text', kind: 'text', name: 't', start: 0, duration: 1,
  trimIn: 0, trimOut: 1, volume: 1, opacity: 1, fontSize: 40, color: '#fff', x: 0.2, y: 0.3,
}

describe('clip attributes', () => {
  it('copies transferable video properties and skips text-only fields', () => {
    const attrs = copyClipAttributes(video)
    expect(attrs.volume).toBe(0.4)
    expect(attrs.opacity).toBe(0.8)
    expect(attrs.fontSize).toBeUndefined()
  })

  it('skips volume on text and clamps pasted fades', () => {
    const pasted = applyClipAttributes({ ...text, duration: 0.4 }, { volume: 0.2, fadeIn: 1, fadeOut: 1, opacity: 0.5 })
    expect(pasted.volume).toBe(1)
    expect((pasted.fadeIn ?? 0) + (pasted.fadeOut ?? 0)).toBeLessThanOrEqual(0.4 + 1e-9)
    expect(pasted.opacity).toBe(0.5)
  })
})
