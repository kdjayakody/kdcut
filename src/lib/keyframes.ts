import { clamp } from './time'
import type { TimelineClip } from '../types'

export const KEYFRAME_PROPS = ['opacity', 'x', 'y', 'scale', 'rotation', 'volume'] as const
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number]
export const KEYFRAME_EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'bezier'] as const
export type KeyframeEasing = (typeof KEYFRAME_EASINGS)[number]

export interface KeyframeBezier {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Keyframe {
  time: number
  value: number
  easing: KeyframeEasing
  bezier?: KeyframeBezier
}

export const EASING_PRESETS: Record<Exclude<KeyframeEasing, 'bezier' | 'hold'>, KeyframeBezier | null> = {
  linear: { x1: 0, y1: 0, x2: 1, y2: 1 },
  easeIn: { x1: 0.42, y1: 0, x2: 1, y2: 1 },
  easeOut: { x1: 0, y1: 0, x2: 0.58, y2: 1 },
  easeInOut: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 },
}

export type ClipKeyframes = Partial<Record<KeyframeProp, Keyframe[]>>

const PROP_RANGE: Record<KeyframeProp, [number, number]> = {
  opacity: [0, 1],
  x: [-1, 2],
  y: [-1, 2],
  scale: [0.05, 8],
  rotation: [-3600, 3600],
  volume: [0, 4],
}

export function isKeyframeProp(value: unknown): value is KeyframeProp {
  return typeof value === 'string' && (KEYFRAME_PROPS as readonly string[]).includes(value)
}

export function isKeyframeEasing(value: unknown): value is KeyframeEasing {
  return typeof value === 'string' && (KEYFRAME_EASINGS as readonly string[]).includes(value)
}

export function clampKeyframeValue(prop: KeyframeProp, value: number): number {
  const [min, max] = PROP_RANGE[prop]
  if (!Number.isFinite(value)) return min
  return clamp(value, min, max)
}

export function sanitizeKeyframes(value: unknown, duration: number): ClipKeyframes | undefined {
  if (!value || typeof value !== 'object') return undefined
  const source = value as Record<string, unknown>
  const next: ClipKeyframes = {}
  const maxTime = Number.isFinite(duration) && duration > 0 ? duration : 0
  for (const prop of KEYFRAME_PROPS) {
    const list = source[prop]
    if (!Array.isArray(list)) continue
    const frames: Keyframe[] = []
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const frame = item as Partial<Keyframe>
      if (!Number.isFinite(frame.time) || !Number.isFinite(frame.value)) continue
      const bezier = sanitizeBezier(frame.bezier)
      frames.push({
        time: clamp(frame.time as number, 0, maxTime),
        value: clampKeyframeValue(prop, frame.value as number),
        easing: isKeyframeEasing(frame.easing) ? frame.easing : 'linear',
        ...(bezier ? { bezier } : {}),
      })
    }
    frames.sort((a, b) => a.time - b.time)
    const unique: Keyframe[] = []
    for (const frame of frames) {
      const last = unique[unique.length - 1]
      if (last && Math.abs(last.time - frame.time) < 1e-6) unique[unique.length - 1] = frame
      else unique.push(frame)
    }
    if (unique.length > 0) next[prop] = unique
  }
  return Object.keys(next).length > 0 ? next : undefined
}

function sanitizeBezier(value: unknown): KeyframeBezier | undefined {
  if (!value || typeof value !== 'object') return undefined
  const bezier = value as Partial<KeyframeBezier>
  if (![bezier.x1, bezier.y1, bezier.x2, bezier.y2].every((item) => Number.isFinite(item))) return undefined
  return {
    x1: clamp(bezier.x1 as number, 0, 1),
    y1: bezier.y1 as number,
    x2: clamp(bezier.x2 as number, 0, 1),
    y2: bezier.y2 as number,
  }
}

function cubic(t: number, a: number, b: number): number {
  const u = 1 - t
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
}

function bezierY(x: number, bezier: KeyframeBezier): number {
  let t = x
  for (let i = 0; i < 8; i += 1) {
    const current = cubic(t, bezier.x1, bezier.x2)
    const dx = 3 * (1 - t) * (1 - t) * bezier.x1 + 6 * (1 - t) * t * (bezier.x2 - bezier.x1) + 3 * t * t * (1 - bezier.x2)
    if (Math.abs(dx) < 1e-6) break
    t = clamp(t - (current - x) / dx, 0, 1)
  }
  return cubic(t, bezier.y1, bezier.y2)
}

function ease(t: number, easing: KeyframeEasing, bezier?: KeyframeBezier): number {
  const x = clamp(t, 0, 1)
  if (easing === 'hold') return 0
  if (easing === 'easeIn') return x * x
  if (easing === 'easeOut') return 1 - (1 - x) * (1 - x)
  if (easing === 'easeInOut') return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2
  if (easing === 'bezier' && bezier) return bezierY(x, bezier)
  return x
}

export function evaluateKeyframes(frames: Keyframe[] | undefined, localTime: number, fallback: number): number {
  if (!frames || frames.length === 0) return fallback
  if (localTime <= frames[0].time) return frames[0].value
  const last = frames[frames.length - 1]
  if (localTime >= last.time) return last.value
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i]
    const b = frames[i + 1]
    if (localTime < a.time || localTime > b.time) continue
    const span = b.time - a.time
    if (span <= 1e-9) return b.value
    const t = ease((localTime - a.time) / span, a.easing, a.bezier)
    return a.value + (b.value - a.value) * t
  }
  return fallback
}

export function clipBaseValue(clip: TimelineClip, prop: KeyframeProp): number {
  if (prop === 'opacity') return Number.isFinite(clip.opacity) ? clip.opacity : 1
  if (prop === 'volume') return Number.isFinite(clip.volume) ? clip.volume : 1
  if (prop === 'x') return clip.x ?? (clip.kind === 'text' ? 0.5 : 0.5)
  if (prop === 'y') return clip.y ?? (clip.kind === 'text' ? 0.82 : 0.5)
  if (prop === 'scale') return clip.scale ?? 1
  return clip.rotation ?? 0
}

export function evaluateClipProp(clip: TimelineClip, prop: KeyframeProp, playhead: number): number {
  const local = playhead - clip.start
  return evaluateKeyframes(clip.keyframes?.[prop], local, clipBaseValue(clip, prop))
}

export function resolvedClip(clip: TimelineClip, playhead: number): TimelineClip {
  if (!clip.keyframes) return clip
  return {
    ...clip,
    opacity: evaluateClipProp(clip, 'opacity', playhead),
    volume: evaluateClipProp(clip, 'volume', playhead),
    x: evaluateClipProp(clip, 'x', playhead),
    y: evaluateClipProp(clip, 'y', playhead),
    scale: evaluateClipProp(clip, 'scale', playhead),
    rotation: evaluateClipProp(clip, 'rotation', playhead),
  }
}

function upsertAt(frames: Keyframe[], time: number, value: number, easing: KeyframeEasing): Keyframe[] {
  const next = frames.filter((frame) => Math.abs(frame.time - time) >= 1e-6)
  next.push({ time, value, easing })
  next.sort((a, b) => a.time - b.time)
  return next
}

export function splitKeyframes(
  keyframes: ClipKeyframes | undefined,
  offset: number,
  leftDuration: number,
  rightDuration: number,
  clip: TimelineClip,
): { left?: ClipKeyframes; right?: ClipKeyframes } {
  if (!keyframes) return {}
  const left: ClipKeyframes = {}
  const right: ClipKeyframes = {}
  for (const prop of KEYFRAME_PROPS) {
    const frames = keyframes[prop]
    if (!frames || frames.length === 0) continue
    const value = evaluateKeyframes(frames, offset, clipBaseValue(clip, prop))
    const easing = frames.find((frame) => frame.time >= offset)?.easing ?? frames[frames.length - 1].easing
    const leftFrames = frames.filter((frame) => frame.time < offset - 1e-9).map((frame) => ({ ...frame }))
    const rightFrames = frames
      .filter((frame) => frame.time > offset + 1e-9)
      .map((frame) => ({ ...frame, time: frame.time - offset }))
    left[prop] = upsertAt(leftFrames, leftDuration, value, easing)
    right[prop] = upsertAt(rightFrames, 0, value, easing)
    left[prop] = sanitizeKeyframes({ [prop]: left[prop] }, leftDuration)?.[prop]
    right[prop] = sanitizeKeyframes({ [prop]: right[prop] }, rightDuration)?.[prop]
  }
  return {
    left: Object.keys(left).length ? left : undefined,
    right: Object.keys(right).length ? right : undefined,
  }
}

export function trimKeyframes(
  keyframes: ClipKeyframes | undefined,
  edge: 'start' | 'end',
  delta: number,
  nextDuration: number,
  clip: TimelineClip,
): ClipKeyframes | undefined {
  if (!keyframes) return undefined
  const next: ClipKeyframes = {}
  for (const prop of KEYFRAME_PROPS) {
    const frames = keyframes[prop]
    if (!frames || frames.length === 0) continue
    if (edge === 'start') {
      const value = evaluateKeyframes(frames, delta, clipBaseValue(clip, prop))
      const shifted = frames
        .filter((frame) => frame.time >= delta - 1e-9)
        .map((frame) => ({ ...frame, time: Math.max(0, frame.time - delta) }))
      next[prop] = upsertAt(shifted, 0, value, frames[0].easing)
    } else {
      const value = evaluateKeyframes(frames, nextDuration, clipBaseValue(clip, prop))
      const kept = frames.filter((frame) => frame.time <= nextDuration + 1e-9).map((frame) => ({ ...frame }))
      next[prop] = upsertAt(kept, nextDuration, value, frames[frames.length - 1].easing)
    }
  }
  return sanitizeKeyframes(next, nextDuration)
}

export function setKeyframe(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProp,
  time: number,
  value: number,
  easing: KeyframeEasing,
  duration: number,
): ClipKeyframes {
  const current = { ...(keyframes ?? {}) }
  const frames = [...(current[prop] ?? [])]
  current[prop] = upsertAt(frames, clamp(time, 0, duration), clampKeyframeValue(prop, value), easing)
  return sanitizeKeyframes(current, duration) ?? {}
}

export function removeKeyframe(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProp,
  time: number,
  duration: number,
): ClipKeyframes | undefined {
  if (!keyframes?.[prop]) return keyframes
  const next = { ...keyframes, [prop]: keyframes[prop]!.filter((frame) => Math.abs(frame.time - time) >= 1e-4) }
  if (next[prop]!.length === 0) delete next[prop]
  return sanitizeKeyframes(next, duration)
}
