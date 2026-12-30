import { clamp } from './time'
import type { TimelineClip } from '../types'

export const TRANSITION_TYPES = ['crossfade', 'dip', 'wipe', 'slide'] as const
export type TransitionType = (typeof TRANSITION_TYPES)[number]

export interface TimelineTransition {
  id: string
  trackId: string
  leftClipId: string
  rightClipId: string
  type: TransitionType
  duration: number
}

export function isTransitionType(value: unknown): value is TransitionType {
  return typeof value === 'string' && (TRANSITION_TYPES as readonly string[]).includes(value)
}

export function clipEnd(clip: TimelineClip): number {
  return clip.start + clip.duration
}

export function clipsAreAdjacent(left: TimelineClip, right: TimelineClip): boolean {
  return left.trackId === right.trackId && Math.abs(clipEnd(left) - right.start) <= 1e-3
}

export function maxTransitionDuration(left: TimelineClip, right: TimelineClip): number {
  const leftHandle = Math.max(0, left.duration)
  const rightHandle = Math.max(0, right.duration)
  return Math.max(0, Math.min(leftHandle, rightHandle, 4))
}

export function clampTransitionDuration(left: TimelineClip, right: TimelineClip, duration: number): number {
  const max = maxTransitionDuration(left, right)
  if (max < 0.05) return 0
  return clamp(Number.isFinite(duration) ? duration : 0.5, 0.05, max)
}

export function findTransition(
  transitions: TimelineTransition[] | undefined,
  leftClipId: string,
  rightClipId: string,
): TimelineTransition | undefined {
  return transitions?.find((item) => item.leftClipId === leftClipId && item.rightClipId === rightClipId)
}

export function activeTransitionAt(
  transitions: TimelineTransition[] | undefined,
  clips: TimelineClip[],
  playhead: number,
  trackId?: string,
): { transition: TimelineTransition; left: TimelineClip; right: TimelineClip; progress: number } | null {
  if (!transitions || transitions.length === 0) return null
  const byId = new Map(clips.map((clip) => [clip.id, clip]))
  for (const transition of transitions) {
    if (trackId && transition.trackId !== trackId) continue
    const left = byId.get(transition.leftClipId)
    const right = byId.get(transition.rightClipId)
    if (!left || !right || !clipsAreAdjacent(left, right)) continue
    const duration = clampTransitionDuration(left, right, transition.duration)
    if (duration <= 0) continue
    const cut = clipEnd(left)
    const start = cut - duration / 2
    const end = cut + duration / 2
    if (playhead < start || playhead >= end) continue
    return { transition: { ...transition, duration }, left, right, progress: (playhead - start) / duration }
  }
  return null
}

export function transitionWindow(left: TimelineClip, duration: number): { start: number; end: number; cut: number } {
  const cut = clipEnd(left)
  return { start: cut - duration / 2, end: cut + duration / 2, cut }
}

export function sanitizeTransitions(value: unknown, clips: TimelineClip[]): TimelineTransition[] {
  if (!Array.isArray(value)) return []
  const byId = new Map(clips.map((clip) => [clip.id, clip]))
  const next: TimelineTransition[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<TimelineTransition>
    if (typeof raw.id !== 'string' || typeof raw.leftClipId !== 'string' || typeof raw.rightClipId !== 'string') continue
    const left = byId.get(raw.leftClipId)
    const right = byId.get(raw.rightClipId)
    if (!left || !right || !clipsAreAdjacent(left, right)) continue
    const duration = clampTransitionDuration(left, right, Number(raw.duration))
    if (duration <= 0) continue
    next.push({
      id: raw.id,
      trackId: left.trackId,
      leftClipId: left.id,
      rightClipId: right.id,
      type: isTransitionType(raw.type) ? raw.type : 'crossfade',
      duration,
    })
  }
  return next
}

export function pruneTransitions(transitions: TimelineTransition[] | undefined, clips: TimelineClip[]): TimelineTransition[] {
  return sanitizeTransitions(transitions ?? [], clips)
}

/** Audio gains for a transition. Dip fades through silence; other types crossfade. */
export function transitionAudioGains(type: TransitionType, progress: number): { left: number; right: number } {
  const t = clamp(progress, 0, 1)
  if (type === 'dip') {
    if (t < 0.5) return { left: 1 - t * 2, right: 0 }
    return { left: 0, right: (t - 0.5) * 2 }
  }
  return { left: 1 - t, right: t }
}
