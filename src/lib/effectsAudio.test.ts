import { describe, expect, it } from 'vitest'
import { evaluateKeyframes, splitKeyframes } from './keyframes'
import { activeTransitionAt, clampTransitionDuration, transitionAudioGains } from './transitions'
import { denoiseImageData, noiseVariance } from './videoDenoise'
import { computeScopes } from './colorScopes'
import { applyGain, loudnessGain, measureLufs } from './loudness'
import { channelRms, dominantFrequency, processVoiceChannel, reduceNoiseChannel, VOICE_PRESET_SETTINGS } from './audioDsp'
import { duckingGain, panGains, trackGain, trackPan } from './audioMixGraph'
import { grainWindow } from './audioScrub'
import type { TimelineClip } from '../types'

function fakeImage(width: number, height: number): ImageData {
  return { width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' } as ImageData
}

function tone(frequency: number, seconds: number, sampleRate = 48000, amplitude = 0.2): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate))
  for (let i = 0; i < out.length; i += 1) out[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * amplitude
  return out
}

function clip(partial: Partial<TimelineClip> & Pick<TimelineClip, 'id' | 'start' | 'duration'>): TimelineClip {
  return {
    trackId: 'track_video',
    kind: 'video',
    name: partial.id,
    trimIn: 0,
    trimOut: partial.duration,
    volume: 1,
    opacity: 1,
    ...partial,
  }
}

describe('keyframes', () => {
  it('interpolates opacity from 0 to 1', () => {
    const frames = [
      { time: 0, value: 0, easing: 'linear' as const },
      { time: 1, value: 1, easing: 'linear' as const },
    ]
    expect(evaluateKeyframes(frames, 0, 1)).toBe(0)
    expect(evaluateKeyframes(frames, 0.5, 1)).toBeCloseTo(0.5, 5)
    expect(evaluateKeyframes(frames, 1, 1)).toBe(1)
  })

  it('keeps a split animation continuous', () => {
    const source = clip({
      id: 'a',
      start: 0,
      duration: 2,
      keyframes: { opacity: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 1, easing: 'linear' }] },
    })
    const split = splitKeyframes(source.keyframes, 1, 1, 1, source)
    expect(evaluateKeyframes(split.left?.opacity, 1, 1)).toBeCloseTo(0.5, 5)
    expect(evaluateKeyframes(split.right?.opacity, 0, 1)).toBeCloseTo(0.5, 5)
  })
})

describe('transitions', () => {
  it('limits duration to the shorter clip and crossfades audio', () => {
    const left = clip({ id: 'l', start: 0, duration: 2 })
    const right = clip({ id: 'r', start: 2, duration: 1 })
    expect(clampTransitionDuration(left, right, 3)).toBe(1)
    const hit = activeTransitionAt(
      [{ id: 't', trackId: 'track_video', leftClipId: 'l', rightClipId: 'r', type: 'crossfade', duration: 1 }],
      [left, right],
      2,
    )
    expect(hit?.progress).toBeCloseTo(0.5, 5)
    expect(transitionAudioGains('crossfade', 0.5)).toEqual({ left: 0.5, right: 0.5 })
    expect(transitionAudioGains('dip', 0.25).right).toBe(0)
  })
})

describe('video denoise and scopes', () => {
  it('reduces pixel variance on noisy frames', () => {
    const image = fakeImage(16, 16)
    for (let i = 0; i < image.data.length; i += 4) {
      const noise = (i * 17) % 40
      image.data[i] = 80 + noise
      image.data[i + 1] = 80 + noise
      image.data[i + 2] = 80 + noise
      image.data[i + 3] = 255
    }
    const before = noiseVariance(image)
    denoiseImageData(image, { luma: 1, chroma: 1 })
    expect(noiseVariance(image)).toBeLessThan(before)
  })

  it('builds histogram peaks from a solid frame', () => {
    const image = fakeImage(8, 8)
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 200
      image.data[i + 1] = 10
      image.data[i + 2] = 10
      image.data[i + 3] = 255
    }
    const scopes = computeScopes(image)
    expect(scopes.histogram.r[200]).toBe(64)
    expect(scopes.histogram.g[10]).toBe(64)
  })
})

describe('audio measurements', () => {
  it('measures a 1 kHz tone near the expected frequency and level', () => {
    const samples = tone(1000, 0.5, 48000, 0.25)
    expect(dominantFrequency(samples, 48000)).toBeGreaterThan(900)
    expect(dominantFrequency(samples, 48000)).toBeLessThan(1100)
    expect(channelRms(samples)).toBeGreaterThan(0.15)
    expect(channelRms(samples)).toBeLessThan(0.2)
  })

  it('normalizes loudness toward -14 LUFS within 1 LU', () => {
    const left = tone(1000, 1, 48000, 0.05)
    const right = new Float32Array(left)
    const measured = measureLufs([left, right], 48000)
    const gain = loudnessGain(measured, -14)
    applyGain([left, right], gain)
    const after = measureLufs([left, right], 48000)
    expect(Math.abs(after - -14)).toBeLessThan(1)
  })

  it('shifts pitch upward and lowers noise-gated quiet frames', () => {
    const source = tone(440, 0.4)
    const shifted = processVoiceChannel(source, VOICE_PRESET_SETTINGS.chipmunk, 48000)
    expect(dominantFrequency(shifted, 48000)).toBeGreaterThan(dominantFrequency(source, 48000) + 80)
    const quiet = new Float32Array(2048).fill(0.005)
    const cleaned = reduceNoiseChannel(quiet, 1, 48000)
    expect(channelRms(cleaned)).toBeLessThan(channelRms(quiet))
  })

  it('pans, ducks and sizes scrub grains', () => {
    expect(trackGain({ id: 'a', kind: 'audio', name: 'A1', gain: 0.5 })).toBe(0.5)
    expect(trackPan({ id: 'a', kind: 'audio', name: 'A1', pan: -1 })).toBe(-1)
    expect(panGains(-1).left).toBeGreaterThan(panGains(-1).right)
    expect(duckingGain({ enabled: true, amount: 0.6, voiceEnergy: 0.2 })).toBeCloseTo(0.4, 5)
    expect(grainWindow(1).duration).toBeCloseTo(0.08, 5)
  })
})
