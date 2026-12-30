import { DEFAULT_FRAME_RATE, MIN_CLIP_DURATION, PROJECT_FRAME_RATES } from '../types'

export function isProjectFrameRate(value: number): boolean {
  return PROJECT_FRAME_RATES.some((rate) => Math.abs(rate - value) < 1e-6)
}

export function normalizeFrameRate(value: unknown): number {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (typeof numeric !== 'number' || !Number.isFinite(numeric) || numeric <= 0) return DEFAULT_FRAME_RATE
  const match = PROJECT_FRAME_RATES.find((rate) => Math.abs(rate - numeric) < 1e-6)
  return match ?? DEFAULT_FRAME_RATE
}

export function frameDuration(fps: number): number {
  const rate = fps > 0 ? fps : DEFAULT_FRAME_RATE
  return 1 / rate
}

export function snapToFrame(seconds: number, fps: number): number {
  if (!Number.isFinite(seconds)) return 0
  const rate = fps > 0 ? fps : DEFAULT_FRAME_RATE
  return Math.round(seconds * rate) / rate
}

export function minClipDuration(fps?: number): number {
  if (!fps || fps <= 0) return MIN_CLIP_DURATION
  return Math.max(MIN_CLIP_DURATION, 1 / fps)
}

export function normalizeClipTimes<T extends { start: number; duration: number; trimIn: number; trimOut: number; speed?: number }>(
  clip: T,
  fps: number,
): T {
  const start = Math.max(0, snapToFrame(clip.start, fps))
  const duration = Math.max(minClipDuration(fps), snapToFrame(clip.duration, fps))
  const trimIn = Math.max(0, snapToFrame(clip.trimIn, fps))
  const speed = Number.isFinite(clip.speed) ? Math.min(4, Math.max(0.25, clip.speed ?? 1)) : 1
  return {
    ...clip,
    start,
    duration,
    trimIn,
    trimOut: trimIn + duration * speed,
  }
}
