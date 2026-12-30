import { describe, expect, it } from 'vitest'
import { applyFallbackCommand } from '../engine/fallback'
import { flattenTimeline, wouldNestInsideSelf } from './compound'
import { detectSceneCuts } from './sceneDetect'
import { detectSilenceRanges } from './silenceDetect'
import { evaluateKeyframes } from './keyframes'
import { actionForChord, findConflicts, loadKeymap } from './keymap'
import { presetSpeedCurve, sourceOffsetAtTimeline, timelineDurationForClip } from './speedRamp'
import { sourceTimeForClip } from './transform'
import { parseFrameDelta, trimMonitorFrames } from './trimMonitor'
import { visibleWindow, windowFromPointer } from './minimap'
import type { TimelineClip } from '../types'
import type { TimelineState } from '../engine/protocol'

function clip(partial: Partial<TimelineClip> & Pick<TimelineClip, 'id'>): TimelineClip {
  return {
    trackId: 'track_video',
    kind: 'video',
    name: partial.id,
    start: 0,
    duration: 4,
    trimIn: 0,
    trimOut: 4,
    volume: 1,
    opacity: 1,
    assetId: 'a1',
    ...partial,
  }
}

describe('pro timeline editing', () => {
  it('maps a speed ramp so duration and source time stay consistent', () => {
    const ramp = clip({
      id: 'r1',
      speedCurve: presetSpeedCurve('Bullet', 4),
    })
    const duration = timelineDurationForClip(ramp)
    expect(duration).toBeGreaterThan(1)
    const mid = sourceOffsetAtTimeline(ramp, duration / 2)
    expect(mid).toBeGreaterThan(0)
    expect(sourceTimeForClip({ ...ramp, duration }, duration / 2)).toBeCloseTo(mid, 5)
  })

  it('evaluates bezier and ease-in-out keyframes', () => {
    const eased = evaluateKeyframes([
      { time: 0, value: 0, easing: 'easeInOut' },
      { time: 1, value: 1, easing: 'linear' },
    ], 0.5, 0)
    expect(eased).toBeGreaterThan(0.4)
    expect(eased).toBeLessThan(0.6)
    const bezier = evaluateKeyframes([
      { time: 0, value: 0, easing: 'bezier', bezier: { x1: 0.2, y1: 0, x2: 0.8, y2: 1 } },
      { time: 1, value: 1, easing: 'linear' },
    ], 0.5, 0)
    expect(bezier).toBeGreaterThan(0)
    expect(bezier).toBeLessThan(1)
  })

  it('applies a numeric slip trim through the engine', () => {
    const state: TimelineState = {
      clips: [clip({ id: 'c1', trimIn: 1, trimOut: 5, duration: 4 })],
      tracks: [{ id: 'track_video', kind: 'video', name: 'V1' }],
      markers: [],
      playhead: 0,
      frameRate: 30,
    }
    const result = applyFallbackCommand(state, {
      v: 1, type: 'NumericTrim', clipId: 'c1', tool: 'slip', frames: 3, sourceDuration: 8,
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.timeline.clips[0].trimIn).toBeCloseTo(1.1, 5)
  })

  it('creates and decomposes a compound clip', () => {
    const state: TimelineState = {
      clips: [clip({ id: 'c1', start: 0 }), clip({ id: 'c2', start: 4 })],
      tracks: [{ id: 'track_video', kind: 'video', name: 'V1' }],
      markers: [],
      playhead: 0,
    }
    const sequence = {
      id: 'seq1',
      name: 'Compound clip',
      clips: [clip({ id: 'c1', start: 0 }), clip({ id: 'c2', start: 4 })],
      tracks: state.tracks,
    }
    const created = applyFallbackCommand(state, {
      v: 1,
      type: 'CreateCompoundClip',
      ids: ['c1', 'c2'],
      sequence,
      clip: clip({ id: 'compound', kind: 'compound', compoundId: 'seq1', start: 0, duration: 8, trimOut: 8 }),
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.timeline.clips).toHaveLength(1)
    const flat = flattenTimeline(created.timeline.clips, created.timeline.sequences, created.timeline.tracks)
    expect(flat.clips.length).toBeGreaterThan(0)
    const decomposed = applyFallbackCommand(created.timeline, { v: 1, type: 'DecomposeCompoundClip', clipId: 'compound' })
    expect(decomposed.ok).toBe(true)
    expect(wouldNestInsideSelf([sequence], 'seq1', 'seq1')).toBe(true)
  })

  it('detects silence and scene cuts from local samples', () => {
    const samples = new Float32Array(48000)
    for (let i = 8000; i < 16000; i += 1) samples[i] = 0.4
    const ranges = detectSilenceRanges(samples, 48000, { threshold: 0.05, minDuration: 0.1, padding: 0 })
    expect(ranges.length).toBeGreaterThan(0)
    const dark = new Uint8ClampedArray(64 * 36 * 4)
    const bright = new Uint8ClampedArray(64 * 36 * 4).fill(255)
    const cuts = detectSceneCuts([
      { time: 0, pixels: dark },
      { time: 0.2, pixels: bright },
    ], 0.5)
    expect(cuts).toHaveLength(1)
  })

  it('keeps overview, trim monitor and keymap helpers stable', () => {
    expect(visibleWindow(100, 400, 50, 20).start).toBeCloseTo(2)
    expect(windowFromPointer(50, 100, 10, 2).start).toBeGreaterThanOrEqual(0)
    expect(parseFrameDelta('+4')).toBe(4)
    expect(trimMonitorFrames({
      tool: 'slip',
      clips: [clip({ id: 'c1' })],
      selectedClipId: 'c1',
      playhead: 0,
      frameRate: 30,
    })?.leftSource).toBe(0)
    const map = loadKeymap()
    expect(actionForChord(map, 'space')).toBe('playPause')
    expect(findConflicts(map, 'playPause', ['j']).length).toBeGreaterThan(0)
  })
})
