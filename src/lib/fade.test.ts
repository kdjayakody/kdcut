import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clampFadeDuration, clampFades, effectiveOpacity, supportsVisualFade } from './fade'
import { loadProjectSnapshot, saveProjectSnapshot } from './persist'
import { DEFAULT_TRACKS, useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: 'clip_1',
    trackId: 'track_video',
    kind: 'video',
    name: 'clip.mp4',
    start: 0,
    duration: 5,
    trimIn: 0,
    trimOut: 5,
    volume: 1,
    opacity: 1,
    ...overrides,
  }
}

describe('fade helpers', () => {
  it('enables visual fades only for non-audio clips', () => {
    expect(supportsVisualFade('video')).toBe(true)
    expect(supportsVisualFade('image')).toBe(true)
    expect(supportsVisualFade('text')).toBe(true)
    expect(supportsVisualFade('generated')).toBe(true)
    expect(supportsVisualFade('audio')).toBe(false)
  })

  it('clamps individual fade durations safely', () => {
    expect(clampFadeDuration(1.5, 5)).toBe(1.5)
    expect(clampFadeDuration(-2, 5)).toBe(0)
    expect(clampFadeDuration(10, 5)).toBe(5)
    expect(clampFadeDuration(Number.NaN, 5)).toBe(0)
    expect(clampFadeDuration(Number.POSITIVE_INFINITY, 5)).toBe(0)
    expect(clampFadeDuration(1, 0)).toBe(0)
    expect(clampFadeDuration(undefined, 5)).toBe(0)
  })

  it('clamps combined fades so fadeIn + fadeOut never exceed duration', () => {
    expect(clampFades(1, 2, 5)).toEqual({ fadeIn: 1, fadeOut: 2 })
    expect(clampFades(10, 0, 4)).toEqual({ fadeIn: 4, fadeOut: 0 })
    const scaled = clampFades(3, 3, 4)
    expect(scaled.fadeIn).toBeCloseTo(2, 5)
    expect(scaled.fadeOut).toBeCloseTo(2, 5)
    const asymmetric = clampFades(3, 1, 2)
    expect(asymmetric.fadeIn).toBeCloseTo(4 / 3, 5)
    expect(asymmetric.fadeOut).toBeCloseTo(2 / 3, 5)
  })

  it('ramps opacity gradually during fade-in and fade-out', () => {
    const clip = makeClip({ start: 2, duration: 5, opacity: 1, fadeIn: 1, fadeOut: 1 })
    expect(effectiveOpacity(clip, 1.99)).toBe(0)
    expect(effectiveOpacity(clip, 2)).toBe(0)
    expect(effectiveOpacity(clip, 2.5)).toBeCloseTo(0.5, 5)
    expect(effectiveOpacity(clip, 3)).toBe(1)
    expect(effectiveOpacity(clip, 5)).toBe(1)
    expect(effectiveOpacity(clip, 6)).toBe(1)
    expect(effectiveOpacity(clip, 6.5)).toBeCloseTo(0.5, 5)
    expect(effectiveOpacity(clip, 6.9)).toBeCloseTo(0.1, 5)
    expect(effectiveOpacity(clip, 7)).toBe(0)
  })

  it('multiplies fade factor with base clip opacity and handles overlapping fades', () => {
    const dimmed = makeClip({ opacity: 0.8, fadeIn: 1, fadeOut: 1, duration: 4 })
    expect(effectiveOpacity(dimmed, 0.5)).toBeCloseTo(0.4, 5)
    expect(effectiveOpacity(dimmed, 2)).toBeCloseTo(0.8, 5)
    expect(effectiveOpacity(dimmed, 3.5)).toBeCloseTo(0.4, 5)

    const overlapping = makeClip({ opacity: 1, fadeIn: 1, fadeOut: 1, duration: 1 })
    expect(effectiveOpacity(overlapping, 0)).toBe(0)
    expect(effectiveOpacity(overlapping, 0.25)).toBeCloseTo(0.5, 5)
    expect(effectiveOpacity(overlapping, 0.5)).toBeCloseTo(1, 5)
    expect(effectiveOpacity(overlapping, 0.75)).toBeCloseTo(0.5, 5)

    const noFade = makeClip({ opacity: 0.65 })
    expect(effectiveOpacity(noFade, 0)).toBeCloseTo(0.65, 5)
    expect(effectiveOpacity(noFade, 2.5)).toBeCloseTo(0.65, 5)
  })
})

describe('fade state, undo/redo, and persistence', () => {
  beforeEach(() => {
    storage.clear()
    useProjectStore.setState({
      projectName: 'Fade test',
      assets: [],
      tracks: DEFAULT_TRACKS,
      clips: [makeClip()],
      clipboard: [],
      past: [],
      future: [],
      markers: [],
      selectedClipId: 'clip_1',
      selectedClipIds: ['clip_1'],
      selectedMarkerId: null,
      playhead: 2.5,
      playing: false,
      statusMessage: null,
    })
  })

  it('clamps Inspector fade edits, persists them, and supports undo/redo', () => {
    useProjectStore.getState().updateClip('clip_1', { fadeIn: 10 })
    expect(useProjectStore.getState().clips[0].fadeIn).toBe(5)
    expect(loadProjectSnapshot()?.clips[0].fadeIn).toBe(5)

    // Setting fadeOut caps existing fadeIn so sum <= duration
    useProjectStore.getState().updateClip('clip_1', { fadeOut: 2 })
    expect(useProjectStore.getState().clips[0]).toMatchObject({ fadeIn: 3, fadeOut: 2 })

    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips[0].fadeIn).toBe(5)
    expect(useProjectStore.getState().clips[0].fadeOut).toBe(0)

    useProjectStore.getState().redo()
    expect(useProjectStore.getState().clips[0]).toMatchObject({ fadeIn: 3, fadeOut: 2 })
  })

  it('reports when a typed fade is clamped and stays quiet for in-range values', () => {
    useProjectStore.getState().updateClip('clip_1', { fadeIn: 1.5 })
    expect(useProjectStore.getState().statusMessage).toBeNull()
    expect(useProjectStore.getState().clips[0].fadeIn).toBe(1.5)

    useProjectStore.getState().updateClip('clip_1', { fadeIn: 99 })
    expect(useProjectStore.getState().clips[0].fadeIn).toBe(5)
    expect(useProjectStore.getState().statusMessage).toBe('Fade in limited to 5.00 s')

    useProjectStore.getState().setStatusMessage(null)
    useProjectStore.getState().updateClip('clip_1', { fadeOut: 2 })
    expect(useProjectStore.getState().clips[0]).toMatchObject({ fadeIn: 3, fadeOut: 2 })
    expect(useProjectStore.getState().statusMessage).toBe('Fades limited to 3.00 s in and 2.00 s out')
  })

  it('does not add a spurious undo entry when setting an already-zero fade to 0', () => {
    useProjectStore.getState().updateClip('clip_1', { fadeIn: 0 })
    expect(useProjectStore.getState().past).toHaveLength(0)
  })

  it('clamps drag handle fade updates via setClipFade and ignores audio clips', () => {
    useProjectStore.getState().setClipFade('clip_1', 'in', 2)
    useProjectStore.getState().setClipFade('clip_1', 'out', 10)
    expect(useProjectStore.getState().clips[0]).toMatchObject({ fadeIn: 2, fadeOut: 3 })

    useProjectStore.setState({ clips: [makeClip({ id: 'aud_1', kind: 'audio', trackId: 'track_audio' })] })
    useProjectStore.getState().setClipFade('aud_1', 'in', 1)
    expect(useProjectStore.getState().clips[0].fadeIn).toBeUndefined()
  })

  it('clamps fades when trimming or splitting clips', () => {
    useProjectStore.getState().updateClip('clip_1', { fadeIn: 2, fadeOut: 2 })
    useProjectStore.getState().trimClip('clip_1', 'end', 2)
    const trimmed = useProjectStore.getState().clips[0]
    expect(trimmed.duration).toBeCloseTo(2, 5)
    expect(trimmed.fadeIn).toBeCloseTo(1, 5)
    expect(trimmed.fadeOut).toBeCloseTo(1, 5)

    useProjectStore.setState({ playhead: 0.5 })
    useProjectStore.getState().splitSelected()
    const [left, right] = useProjectStore.getState().clips
    expect(left.fadeIn).toBeCloseTo(0.5, 5)
    expect(left.fadeOut).toBe(0)
    expect(right.fadeIn).toBeCloseTo(0.5)
    expect(right.fadeOut).toBeCloseTo(1, 5)
  })

  it.each([1, 2.5, 4])('preserves the rendered ramp when splitting at %s', (cut) => {
    const read = useProjectStore.getState
    read().updateClip('clip_1', { fadeIn: 2, fadeOut: 2, opacity: 0.8 })
    const original = read().clips[0]
    useProjectStore.setState({ playhead: cut })
    read().splitSelected()
    const [left, right] = read().clips
    for (let t = 0; t < 5; t += 0.125) {
      expect(effectiveOpacity(t < cut ? left : right, t)).toBeCloseTo(effectiveOpacity(original, t))
    }
    read().undo()
    expect(read().clips).toEqual([original])
  })

  it('sanitizes persisted fade values on load', () => {
    saveProjectSnapshot({
      version: 1,
      projectName: 'Loaded',
      width: 1280,
      height: 720,
      assets: [],
      tracks: DEFAULT_TRACKS,
      clips: [
        makeClip({
          duration: 4,
          fadeIn: '3' as unknown as number,
          fadeOut: 3,
        }),
      ],
    })
    const loaded = loadProjectSnapshot()
    expect(loaded?.clips[0].fadeIn).toBeCloseTo(2, 5)
    expect(loaded?.clips[0].fadeOut).toBeCloseTo(2, 5)
  })
})
