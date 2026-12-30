import { clamp } from './time'
import { hasSpeedRamp, sourceOffsetAtTimeline } from './speedRamp'
import { clipSpeed } from './clipSpeed'
import type { ClipCrop, FitMode, TimelineClip } from '../types'

export const DEFAULT_CROP: ClipCrop = { x: 0, y: 0, w: 1, h: 1 }

export function clipScale(clip: TimelineClip): number {
  return Number.isFinite(clip.scale) ? clamp(clip.scale ?? 1, 0.05, 8) : 1
}

export function clipRotation(clip: TimelineClip): number {
  return Number.isFinite(clip.rotation) ? (clip.rotation ?? 0) : 0
}

export function clipFit(clip: TimelineClip): FitMode {
  return clip.fit === 'fill' ? 'fill' : 'fit'
}

export function clipCrop(clip: TimelineClip): ClipCrop {
  const crop = clip.crop ?? DEFAULT_CROP
  const x = clamp(Number.isFinite(crop.x) ? crop.x : 0, 0, 0.99)
  const y = clamp(Number.isFinite(crop.y) ? crop.y : 0, 0, 0.99)
  const w = clamp(Number.isFinite(crop.w) ? crop.w : 1, 0.01, 1 - x)
  const h = clamp(Number.isFinite(crop.h) ? crop.h : 1, 0.01, 1 - y)
  return { x, y, w, h }
}

export function fittedRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fit: FitMode,
): { x: number; y: number; w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: dstW, h: dstH }
  const scale = fit === 'fill' ? Math.max(dstW / srcW, dstH / srcH) : Math.min(dstW / srcW, dstH / srcH)
  const w = srcW * scale
  const h = srcH * scale
  return { x: (dstW - w) / 2, y: (dstH - h) / 2, w, h }
}

export function sourceTimeForClip(clip: TimelineClip, playhead: number): number {
  const local = playhead - clip.start
  if (hasSpeedRamp(clip)) {
    const offset = sourceOffsetAtTimeline(clip, local)
    if (clip.reversed) return Math.max(0, clip.trimOut - offset)
    return clip.trimIn + offset
  }
  const speed = clipSpeed(clip)
  if (clip.reversed) return Math.max(0, clip.trimOut - local * speed)
  return clip.trimIn + local * speed
}
