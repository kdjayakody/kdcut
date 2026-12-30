import { describe, expect, it } from 'vitest'
import { applyChangeSet, diffTimeline, FallbackEngineSession } from './session'
import type { TimelineState } from './protocol'

const state: TimelineState = {
  clips: [
    {
      id: 'clip_1',
      trackId: 'track_video',
      assetId: 'asset_v1',
      kind: 'video',
      name: 'clip.mp4',
      start: 0,
      duration: 5,
      trimIn: 0,
      trimOut: 5,
      volume: 1,
      opacity: 1,
    },
  ],
  tracks: [{ id: 'track_video', kind: 'video', name: 'V1' }],
  markers: [],
  playhead: 2,
}

describe('engine session', () => {
  it('returns incremental changes instead of the whole timeline', () => {
    const session = new FallbackEngineSession(state)
    const result = session.apply({ v: 1, type: 'MoveClip', clipId: 'clip_1', start: 1.25 })
    expect(result.ok).toBe(true)
    expect(result.transferredFullTimeline).toBe(false)
    expect(result.changes?.updatedClips).toHaveLength(1)
    expect(result.changes?.addedClips).toHaveLength(0)
    const rebuilt = applyChangeSet(state, result.changes!)
    expect(rebuilt.clips[0]?.start).toBe(1.25)
  })

  it('matches a full snapshot after a sequence of incremental changes', () => {
    const session = new FallbackEngineSession(state)
    session.apply({ v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 2, newClipId: 'clip_2' })
    session.apply({ v: 1, type: 'MoveClip', clipId: 'clip_2', start: 3 })
    const snapshot = session.snapshot()
    const changes = diffTimeline(state, snapshot, session.currentRevision())
    expect(applyChangeSet(state, changes).clips.map((clip) => clip.id).sort()).toEqual(snapshot.clips.map((clip) => clip.id).sort())
  })

  it('rolls back a failed batch without changing undo history', () => {
    const session = new FallbackEngineSession(state)
    const before = session.snapshot()
    const result = session.applyBatch([
      { v: 1, type: 'MoveClip', clipId: 'clip_1', start: 1 },
      { v: 1, type: 'SplitClip', clipId: 'missing', playhead: 1, newClipId: 'clip_x' },
    ])
    expect(result.ok).toBe(false)
    expect(session.snapshot()).toEqual(before)
    expect(session.currentRevision()).toBe(0)
  })
})
