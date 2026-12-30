import { clamp } from './time'
import type { TimelineClip } from '../types'

export const MIN_CLIP_SPEED = 0.25
export const MAX_CLIP_SPEED = 4

export function clipSpeed(clip: Pick<TimelineClip, 'speed'>): number {
  const speed = clip.speed ?? 1
  return Number.isFinite(speed) ? clamp(speed, MIN_CLIP_SPEED, MAX_CLIP_SPEED) : 1
}

export function clipPreservePitch(clip: Pick<TimelineClip, 'preservePitch'>): boolean {
  return clip.preservePitch !== false
}

export function sourceSpan(clip: Pick<TimelineClip, 'trimIn' | 'trimOut'>): number {
  return Math.max(0, clip.trimOut - clip.trimIn)
}

export function timelineDurationForSpan(span: number, speed: number): number {
  return span / Math.max(MIN_CLIP_SPEED, speed)
}

export function sourceDelta(clip: Pick<TimelineClip, 'speed'>, timelineDelta: number): number {
  return timelineDelta * clipSpeed(clip)
}
