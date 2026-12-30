import { DEFAULT_IMAGE_DURATION, MIN_CLIP_DURATION } from '../types'

const STORAGE_KEY = 'kdcut.imageDuration'

export function clampImageDuration(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_IMAGE_DURATION
  return Math.max(MIN_CLIP_DURATION, Math.min(600, value))
}

export function loadDefaultImageDuration(): number {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_IMAGE_DURATION
    return clampImageDuration(Number(raw))
  } catch {
    return DEFAULT_IMAGE_DURATION
  }
}

export function saveDefaultImageDuration(value: number): number {
  const next = clampImageDuration(value)
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(next))
  } catch {
    // Keep the in-memory value even if storage is blocked.
  }
  return next
}
