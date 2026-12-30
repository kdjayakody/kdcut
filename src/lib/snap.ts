export interface SnapTarget {
  time: number
}

export interface SnapResult {
  time: number
  snapped: boolean
  guide: number | null
}

/** Snap `time` to the nearest target within `thresholdPx` at the current zoom. */
export function snapToTargets(
  time: number,
  targets: number[],
  pxPerSecond: number,
  thresholdPx = 8,
): SnapResult {
  const safe = Math.max(0, time)
  const threshold = thresholdPx / Math.max(pxPerSecond, 1)
  let best = safe
  let bestDistance = threshold
  let snapped = false
  for (const target of targets) {
    if (!Number.isFinite(target)) continue
    const distance = Math.abs(safe - target)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = Math.max(0, target)
      snapped = true
    }
  }
  return { time: best, snapped, guide: snapped ? best : null }
}

export function clipSnapTargets(
  clips: Array<{ id: string; start: number; duration: number }>,
  playhead: number,
  ignoreIds: Iterable<string> = [],
): number[] {
  const skip = new Set(ignoreIds)
  const times = [0, playhead]
  for (const clip of clips) {
    if (skip.has(clip.id)) continue
    times.push(clip.start, clip.start + clip.duration)
  }
  return times
}
