import { clamp } from './time'
import type { TextAnim, TimelineClip } from '../types'

export interface TextAnimSample {
  opacity: number
  scale: number
  dx: number
  reveal: number
}

export function evaluateTextAnimation(clip: TimelineClip, playhead: number): TextAnimSample {
  const local = playhead - clip.start
  const duration = Math.max(0.05, clip.duration)
  const window = Math.min(0.45, duration / 2)
  const sample: TextAnimSample = { opacity: 1, scale: 1, dx: 0, reveal: 1 }
  const apply = (kind: TextAnim | undefined, t: number, outgoing: boolean) => {
    if (!kind || kind === 'none') return
    const p = clamp(t, 0, 1)
    if (kind === 'fade') sample.opacity *= outgoing ? 1 - p : p
    if (kind === 'pop') sample.scale *= outgoing ? 1 - 0.25 * p : 0.7 + 0.3 * p
    if (kind === 'slide') sample.dx += outgoing ? p * 40 : (1 - p) * -40
    if (kind === 'typewriter') sample.reveal = outgoing ? 1 - p : p
  }
  if (local < window) apply(clip.textAnimIn, local / window, false)
  if (local > duration - window) apply(clip.textAnimOut, (local - (duration - window)) / window, true)
  return sample
}
