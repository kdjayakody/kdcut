import { describe, expect, it } from 'vitest'
import { applyFallbackCommand, queryFallback } from './fallback'
import { ENGINE_PROTOCOL_VERSION, type EngineCommand, type TimelineState } from './protocol'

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

describe('engine protocol', () => {
  it('round-trips a split command and restores it with the inverse', () => {
    const command: EngineCommand = {
      v: ENGINE_PROTOCOL_VERSION,
      type: 'SplitClip',
      clipId: 'clip_1',
      playhead: 2,
      newClipId: 'clip_2',
    }
    const encoded = JSON.parse(JSON.stringify(command)) as EngineCommand
    expect(encoded).toEqual(command)

    const result = applyFallbackCommand(state, encoded)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.timeline.clips).toHaveLength(2)
    expect(result.inverse.type).toBe('ReplaceTimeline')

    const restored = applyFallbackCommand(result.timeline, result.inverse)
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(restored.timeline.clips).toHaveLength(1)
    expect(restored.timeline.clips[0]?.id).toBe('clip_1')
  })

  it('reports protocol version mismatches', () => {
    const result = applyFallbackCommand(state, {
      v: 99,
      type: 'DeleteClips',
      ids: ['clip_1'],
    } as unknown as EngineCommand)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('Unsupported engine protocol version 99')
  })

  it('answers duration and clip-at-time queries', () => {
    const duration = queryFallback(state, { v: 1, type: 'Duration' })
    expect(duration.ok).toBe(true)
    if (!duration.ok || !('duration' in duration)) return
    expect(duration.duration).toBe(5)

    const hit = queryFallback(state, { v: 1, type: 'ClipAtTime', time: 1.5 })
    expect(hit.ok).toBe(true)
    if (!hit.ok || !('clip' in hit)) return
    expect(hit.clip?.id).toBe('clip_1')
  })
})
