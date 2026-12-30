import { describe, expect, it } from 'vitest'
import {
  clipIsAudible,
  formatVolumeLabel,
  limitSample,
  mapChannels,
  snapVolumeDetent,
  trackIsAudible,
} from './audioMix'
import type { TimelineClip, Track } from '../types'

const tracks: Track[] = [
  { id: 'v', kind: 'video', name: 'V1' },
  { id: 'a', kind: 'audio', name: 'A1' },
]

const clip = (trackId: string): TimelineClip => ({
  id: 'c',
  trackId,
  kind: 'audio',
  name: 'tone',
  start: 0,
  duration: 1,
  trimIn: 0,
  trimOut: 1,
  volume: 1,
  opacity: 1,
})

describe('audio mix helpers', () => {
  it('maps stereo channels for each mode', () => {
    expect(mapChannels(0.8, 0.2, 'stereo')).toEqual([0.8, 0.2])
    expect(mapChannels(0.8, 0.2, 'swap')).toEqual([0.2, 0.8])
    expect(mapChannels(0.8, 0.2, 'left')).toEqual([0.8, 0.8])
    expect(mapChannels(0.8, 0.2, 'right')).toEqual([0.2, 0.2])
    expect(mapChannels(0.8, 0.2, 'mono')).toEqual([0.5, 0.5])
  })

  it('limits peaks above the ceiling without a hard clip at the first overshoot', () => {
    expect(limitSample(0.5)).toBe(0.5)
    const limited = limitSample(1.8)
    expect(limited).toBeGreaterThan(0.99)
    expect(limited).toBeLessThanOrEqual(1)
    expect(limitSample(1.8)).toBeLessThan(1.8)
  })

  it('snaps near 100% and formats percent plus dB', () => {
    expect(snapVolumeDetent(1.02)).toBe(1)
    expect(formatVolumeLabel(2)).toContain('200%')
    expect(formatVolumeLabel(2)).toContain('+6.0 dB')
  })

  it('solos only the soloed tracks and otherwise respects mute', () => {
    expect(trackIsAudible(tracks[0], tracks)).toBe(true)
    const muted = tracks.map((track) => track.id === 'a' ? { ...track, muted: true } : track)
    expect(clipIsAudible(clip('a'), muted)).toBe(false)
    const soloed = muted.map((track) => track.id === 'v' ? { ...track, solo: true } : track)
    expect(clipIsAudible(clip('v'), soloed)).toBe(true)
    expect(clipIsAudible(clip('a'), soloed)).toBe(false)
  })
})
