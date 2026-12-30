import { clamp } from './time'
import type { TimelineClip } from '../types'

export const IN_PRESETS = ['fade-in', 'zoom-in', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'spin-in', 'bounce-in'] as const
export const OUT_PRESETS = ['fade-out', 'zoom-out', 'slide-left-out', 'slide-right-out', 'slide-up-out', 'slide-down-out', 'spin-out', 'bounce-out'] as const
export const COMBO_PRESETS = ['pulse', 'float', 'shake', 'sway'] as const

export interface ClipAnimSample {
  opacity: number
  x: number
  y: number
  scale: number
  rotation: number
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t)
}

function easeIn(t: number): number {
  return t * t
}

export function clampAnimDuration(duration: number, clipDuration: number): number {
  const max = Math.max(0.05, clipDuration)
  if (!Number.isFinite(duration) || duration <= 0) return Math.min(0.5, max)
  return clamp(duration, 0.05, max)
}

export function evaluateClipAnimation(clip: TimelineClip, playhead: number): ClipAnimSample {
  const local = playhead - clip.start
  const duration = clip.duration
  const animDur = clampAnimDuration(clip.animDuration ?? 0.5, duration)
  const sample: ClipAnimSample = {
    opacity: clip.opacity,
    x: clip.x ?? 0.5,
    y: clip.y ?? 0.5,
    scale: clip.scale ?? 1,
    rotation: clip.rotation ?? 0,
  }

  const applyIn = (preset: string | undefined, t: number) => {
    const p = easeOut(clamp(t, 0, 1))
    if (!preset || preset === 'none') return
    if (preset === 'fade-in') sample.opacity *= p
    if (preset === 'zoom-in') sample.scale *= 0.4 + 0.6 * p
    if (preset === 'slide-left') sample.x -= (1 - p) * 0.25
    if (preset === 'slide-right') sample.x += (1 - p) * 0.25
    if (preset === 'slide-up') sample.y += (1 - p) * 0.25
    if (preset === 'slide-down') sample.y -= (1 - p) * 0.25
    if (preset === 'spin-in') sample.rotation += (1 - p) * -90
    if (preset === 'bounce-in') sample.scale *= p < 0.7 ? 0.5 + p : 1.08 - (p - 0.7) * 0.266
  }

  const applyOut = (preset: string | undefined, t: number) => {
    const p = easeIn(clamp(t, 0, 1))
    if (!preset || preset === 'none') return
    if (preset === 'fade-out') sample.opacity *= 1 - p
    if (preset === 'zoom-out') sample.scale *= 1 - 0.6 * p
    if (preset === 'slide-left-out') sample.x -= p * 0.25
    if (preset === 'slide-right-out') sample.x += p * 0.25
    if (preset === 'slide-up-out') sample.y -= p * 0.25
    if (preset === 'slide-down-out') sample.y += p * 0.25
    if (preset === 'spin-out') sample.rotation += p * 90
    if (preset === 'bounce-out') sample.scale *= 1 - 0.5 * p
  }

  if (clip.animIn && local < animDur) applyIn(clip.animIn, local / animDur)
  if (clip.animOut && local > duration - animDur) applyOut(clip.animOut, (local - (duration - animDur)) / animDur)

  if (clip.animCombo === 'pulse') sample.scale *= 1 + 0.06 * Math.sin(local * Math.PI * 2)
  if (clip.animCombo === 'float') sample.y += 0.02 * Math.sin(local * Math.PI * 2)
  if (clip.animCombo === 'shake') sample.x += 0.01 * Math.sin(local * Math.PI * 10)
  if (clip.animCombo === 'sway') sample.rotation += 4 * Math.sin(local * Math.PI * 2)

  return sample
}

export function applyClipAnimation(clip: TimelineClip, playhead: number): TimelineClip {
  if (clip.kind !== 'video' && clip.kind !== 'image' && clip.kind !== 'generated') return clip
  if (!clip.animIn && !clip.animOut && !clip.animCombo) return clip
  const sample = evaluateClipAnimation(clip, playhead)
  return { ...clip, ...sample }
}
