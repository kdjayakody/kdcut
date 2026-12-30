import { applyClipAnimation } from './clipAnim'
import { clamp } from './time'
import type { TimelineClip } from '../types'

export const KEYFRAME_PROPS = ['opacity', 'x', 'y', 'scale', 'rotation', 'volume'] as const
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number]
export const KEYFRAME_EASINGS = ['linear', 'easeIn', 'easeOut', 'hold'] as const
export type KeyframeEasing = (typeof KEYFRAME_EASINGS)[number]

export interface Keyframe {
  time: number
  value: number
  easing: KeyframeEasing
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
      frames.push({
        time: clamp(frame.time as number, 0, maxTime),
        value: clampKeyframeValue(prop, frame.value as number),
        easing: isKeyframeEasing(frame.easing) ? frame.easing : 'linear',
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

function ease(t: number, easing: KeyframeEasing): number {
  const x = clamp(t, 0, 1)
  if (easing === 'hold') return 0
  if (easing === 'easeIn') return x * x
  if (easing === 'easeOut') return 1 - (1 - x) * (1 - x)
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
    const t = ease((localTime - a.time) / span, a.easing)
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
  const keyed = !clip.keyframes ? clip : {
    ...clip,
    opacity: evaluateClipProp(clip, 'opacity', playhead),
    volume: evaluateClipProp(clip, 'volume', playhead),
    x: evaluateClipProp(clip, 'x', playhead),
    y: evaluateClipProp(clip, 'y', playhead),
    scale: evaluateClipProp(clip, 'scale', playhead),
    rotation: evaluateClipProp(clip, 'rotation', playhead),
  }
  return applyClipAnimation(keyed, playhead)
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
