import { describe, expect, it } from 'vitest'
import { clipDisplayName, nextTrackHeight, trackRowHeight } from './clipDisplay'
import type { TimelineClip } from '../types'

const clip: TimelineClip = {
  id: 'c1',
  trackId: 'track_video',
  kind: 'video',
  name: 'Interview A',
  start: 0,
  duration: 2,
  trimIn: 0,
  trimOut: 2,
  volume: 1,
  opacity: 1,
}

describe('clip display helpers', () => {
  it('falls back to the asset name when the clip name is empty', () => {
    expect(clipDisplayName({ ...clip, name: '  ' }, [{ id: 'a', name: 'cam.mp4', kind: 'video', mimeType: 'video/mp4', duration: 2, objectUrl: '', size: 1 }])).toBe('Clip')
    expect(clipDisplayName({ ...clip, name: '', assetId: 'a' }, [{ id: 'a', name: 'cam.mp4', kind: 'video', mimeType: 'video/mp4', duration: 2, objectUrl: '', size: 1 }])).toBe('cam.mp4')
  })

  it('uses collapsed and stored track heights', () => {
    expect(trackRowHeight({ collapsed: true, height: 88 })).toBe(22)
    expect(trackRowHeight({ height: 88 })).toBe(88)
    expect(nextTrackHeight(36)).toBe(56)
  })
})
