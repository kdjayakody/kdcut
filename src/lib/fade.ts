import { clamp } from './time'
import type { ClipKind, TimelineClip } from '../types'

export function supportsVisualFade(kind: ClipKind): boolean {
  return kind !== 'audio'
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

export function effectiveOpacity(
  clip: Pick<TimelineClip, 'start' | 'duration' | 'opacity' | 'fadeIn' | 'fadeOut'>,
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
    factor = Math.min(factor, elapsed / fadeIn)
  }
  const remaining = duration - elapsed
  if (fadeOut > 0 && remaining < fadeOut) {
    factor = Math.min(factor, remaining / fadeOut)
  }
  return clamp(base * factor, 0, 1)
}
