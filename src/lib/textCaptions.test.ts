import { describe, expect, it } from 'vitest'
import { evenWordTimings, CAPTION_STYLES } from './captionStyles'
import { evaluateClipAnimation, IN_PRESETS, OUT_PRESETS, COMBO_PRESETS } from './clipAnim'
import { splitScriptRuns } from './fonts'
import { parseSrt, formatSrt } from './srt'
import { fillerRanges, pauseRanges, shiftTranscript } from './transcript'
import { synthesizeSpeech } from './tts'
import type { TimelineClip } from '../types'

describe('text and captions', () => {
  it('splits Sinhala and Tamil runs from Latin text', () => {
    const runs = splitScriptRuns('Hello යං ශ්‍රී வணக்கம்')
    expect(runs.some((run) => run.script === 'sinhala')).toBe(true)
    expect(runs.some((run) => run.script === 'tamil')).toBe(true)
    expect(runs.some((run) => run.text.includes('ශ්‍රී'))).toBe(true)
  })

  it('parses and writes SRT cues', () => {
    const cues = parseSrt('1\n00:00:01,000 --> 00:00:02,500\nආයුබෝවන්\n')
    expect(cues).toHaveLength(1)
    expect(cues[0].text).toBe('ආයුබෝවන්')
    expect(formatSrt(cues)).toContain('00:00:01,000')
  })

  it('ships four caption styles and even word timings', () => {
    expect(CAPTION_STYLES.length).toBeGreaterThanOrEqual(4)
    const words = evenWordTimings('one two three', 3)
    expect(words).toHaveLength(3)
    expect(words[2].end).toBeCloseTo(3)
  })

  it('finds filler words and long pauses', () => {
    const words = [
      { text: 'um', start: 0, end: 0.2, clipId: 'c' },
      { text: 'hello', start: 1.2, end: 1.5, clipId: 'c' },
    ]
    expect(fillerRanges(words)).toHaveLength(1)
    expect(pauseRanges(words, 0.5)).toHaveLength(1)
    expect(shiftTranscript({ language: 'en', words }, 0, 0.2).words[0].start).toBeCloseTo(1)
  })

  it('evaluates clip animation presets', () => {
    expect(IN_PRESETS).toHaveLength(8)
    expect(OUT_PRESETS).toHaveLength(8)
    expect(COMBO_PRESETS).toHaveLength(4)
    const clip = {
      id: 'c',
      trackId: 'v',
      kind: 'video',
      name: 'v',
      start: 0,
      duration: 2,
      trimIn: 0,
      trimOut: 2,
      volume: 1,
      opacity: 1,
      animIn: 'fade-in',
      animDuration: 0.5,
    } as TimelineClip
    expect(evaluateClipAnimation(clip, 0).opacity).toBeLessThan(0.05)
    expect(evaluateClipAnimation(clip, 0.5).opacity).toBeCloseTo(1)
  })

  it('synthesizes offline speech samples for Sinhala text', () => {
    const generated = synthesizeSpeech('ආයුබෝවන්', { speed: 1, pitch: 1 })
    expect(generated.samples.length).toBeGreaterThan(100)
  })
})
