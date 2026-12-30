import { describe, expect, it } from 'vitest'
import { applyFallbackCommand } from './fallback'
import type { TimelineState } from './protocol'

const tracks = [
  { id: 'track_video', kind: 'video' as const, name: 'V1' },
  { id: 'track_text', kind: 'text' as const, name: 'T1' },
  { id: 'track_audio', kind: 'audio' as const, name: 'A1' },
]

function clip(id: string, start: number, duration: number, trackId = 'track_video') {
  return {
    id,
    trackId,
    assetId: 'a1',
    kind: trackId === 'track_audio' ? 'audio' as const : 'video' as const,
    name: id,
    start,
    duration,
    trimIn: 0,
    trimOut: duration,
    volume: 1,
    opacity: 1,
  }
}

const state: TimelineState = {
  clips: [clip('c1', 0, 2), clip('c2', 3, 2)],
  tracks,
  markers: [],
  playhead: 1,
}

describe('advanced timeline commands', () => {
  it('adds a video track and rejects deleting the last track of a kind', () => {
    const added = applyFallbackCommand(state, {
      v: 1, type: 'AddTrack', track: { id: 'track_video_2', kind: 'video', name: 'V2' },
    })
    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(added.timeline.tracks).toHaveLength(4)
    const removed = applyFallbackCommand(state, { v: 1, type: 'RemoveTrack', trackId: 'track_video' })
    expect(removed.ok).toBe(false)
  })

  it('ripple-deletes a clip and closes the gap', () => {
    const result = applyFallbackCommand(
      { ...state, clips: [clip('c1', 0, 2), clip('c2', 2, 2), clip('c3', 4, 2)] },
      { v: 1, type: 'RippleDelete', ids: ['c2'] },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips.find((item) => item.id === 'c3')?.start).toBe(2)
  })

  it('inserts a clip and pushes later clips right', () => {
    const result = applyFallbackCommand(state, {
      v: 1,
      type: 'InsertClip',
      clip: clip('c3', 0, 1),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips.find((item) => item.id === 'c1')?.start).toBe(1)
  })

  it('slips a clip without moving it', () => {
    const result = applyFallbackCommand(
      { ...state, clips: [{ ...clip('c1', 0, 2), trimIn: 1, trimOut: 3 }] },
      { v: 1, type: 'SlipClip', clipId: 'c1', delta: 0.5, sourceDuration: 5 },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips[0]?.start).toBe(0)
    expect(result.timeline.clips[0]?.trimIn).toBe(1.5)
  })

  it('rejects an out point before the in point', () => {
    const result = applyFallbackCommand(state, { v: 1, type: 'SetInOut', inPoint: 3, outPoint: 1 })
    expect(result.ok).toBe(false)
  })

  it('blocks edits on a locked track', () => {
    const locked = {
      ...state,
      tracks: tracks.map((track) => track.id === 'track_video' ? { ...track, locked: true } : track),
    }
    const result = applyFallbackCommand(locked, { v: 1, type: 'MoveClip', clipId: 'c1', start: 1 })
    expect(result.ok).toBe(false)
  })
})
