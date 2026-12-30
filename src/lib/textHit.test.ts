import { describe, expect, it } from 'vitest'
import { hitTextClip, textClipBox } from './textHit'
import type { TimelineClip } from '../types'

const clip: TimelineClip = {
  id: 't1',
  trackId: 'track_text',
  kind: 'text',
  name: 'Title',
  start: 0,
  duration: 3,
  trimIn: 0,
  trimOut: 3,
  volume: 1,
  opacity: 1,
  text: 'Hello',
  fontSize: 48,
  x: 0.5,
  y: 0.5,
}

describe('text hit testing', () => {
  it('hits a title near its centre and misses far away', () => {
    const box = textClipBox(clip, 1280, 720, (text) => text.length * 24)
    expect(hitTextClip([box], 0.5, 0.5)?.clipId).toBe('t1')
    expect(hitTextClip([box], 0.05, 0.05)).toBeNull()
  })
})
