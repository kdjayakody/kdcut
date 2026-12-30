import { describe, expect, it } from 'vitest'
import { clampEq, EFFECT_PRESETS } from './audioEffects'

describe('audio effects', () => {
  it('clamps EQ bands to a safe range', () => {
    expect(clampEq({ low: 40, mid: -40, high: 1.5 })).toEqual({ low: 12, mid: -12, high: 1.5 })
  })

  it('includes voice and podcast presets', () => {
    expect(EFFECT_PRESETS.voice.compressor.enabled).toBe(true)
    expect(EFFECT_PRESETS.podcast.eq.mid).toBeGreaterThan(0)
  })
})
