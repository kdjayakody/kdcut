import { clamp } from './time'
import type { ClipKind, TimelineClip } from '../types'

export function supportsVisualFade(kind: ClipKind): boolean {
  return kind === 'video' || kind === 'audio' || kind === 'image' || kind === 'text' || kind === 'generated'
}

/** Gain multiplier from clip fade-in and fade-out, independent of opacity. */
export function fadeGain(
  clip: Pick<TimelineClip, 'start' | 'duration' | 'fadeIn' | 'fadeOut' | 'fadeInRange' | 'fadeOutRange'>,
  playhead: number,
): number {
  return effectiveOpacity({ ...clip, opacity: 1 }, playhead)
}

export function clampFadeDuration(value: number | undefined, max: number): number {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 0
  const safeValue = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return clamp(safeValue, 0, safeMax)
}

export function clampFades(
  fadeIn: number | undefined,
  fadeOut: number | undefined,
  duration: number,
): { fadeIn: number; fadeOut: number } {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0
  let nextIn = clampFadeDuration(fadeIn, safeDuration)
  let nextOut = clampFadeDuration(fadeOut, safeDuration)
  const sum = nextIn + nextOut
  if (sum > safeDuration && sum > 0) {
    const scale = safeDuration / sum
    nextIn *= scale
    nextOut *= scale
  }
  return { fadeIn: nextIn, fadeOut: nextOut }
}

type FadeClip = Pick<TimelineClip, 'start' | 'duration' | 'opacity' | 'fadeIn' | 'fadeOut' | 'fadeInRange' | 'fadeOutRange'>

// Both ramps are measured from their outer edge toward the center.
function ramp(range: [number, number] | undefined, fraction: number) {
  if (!range || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) return fraction
  return range[0] + (range[1] - range[0]) * fraction
}

export function sliceFades(clip: FadeClip, from: number, to: number) {
  const { fadeIn, fadeOut } = clampFades(clip.fadeIn, clip.fadeOut, clip.duration)
  function slice(length: number, range: [number, number] | undefined, start: number, end: number) {
    const time = Math.max(0, Math.min(length, end) - start)
    const levels: [number, number] | undefined = time > 0
      ? [ramp(range, start / length), ramp(range, (start + time) / length)]
      : undefined
    return { time, levels }
  }
  const entry = slice(fadeIn, clip.fadeInRange, from, to)
  const exit = slice(fadeOut, clip.fadeOutRange, clip.duration - to, clip.duration - from)
  return { fadeIn: entry.time, fadeInRange: entry.levels, fadeOut: exit.time, fadeOutRange: exit.levels }
}

export function effectiveOpacity(
  clip: FadeClip,
  playhead: number,
): number {
  const base = Number.isFinite(clip.opacity) ? clamp(clip.opacity, 0, 1) : 1
  const duration = Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : 0
  if (duration <= 0) return 0
  const elapsed = playhead - clip.start
  if (elapsed < 0 || elapsed >= duration) return 0
  const { fadeIn, fadeOut } = clampFades(clip.fadeIn, clip.fadeOut, duration)
  let factor = 1
  if (fadeIn > 0 && elapsed < fadeIn) {
    factor = ramp(clip.fadeInRange, elapsed / fadeIn)
  }
  const remaining = duration - elapsed
  if (fadeOut > 0 && remaining <= fadeOut) {
    factor = ramp(clip.fadeOutRange, remaining / fadeOut)
  }
  return clamp(base * factor, 0, 1)
}
