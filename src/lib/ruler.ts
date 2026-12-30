export function rulerTicks(duration: number, minimumStep = 1): number[] {
  const end = Math.ceil(duration + 4)
  const step = Math.max(minimumStep, Math.ceil(end / 1000 / minimumStep) * minimumStep)
  return Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step)
}

/** Ruler label: frames at high zoom, seconds under a minute, then m:ss. */
export function formatTick(seconds: number, fps = 30): string {
  const frames = Math.round(seconds * fps)
  if (seconds > 0 && Math.abs(seconds * fps - frames) < 1e-6 && frames % fps !== 0) {
    return `${frames}f`
  }
  if (seconds < 60) return `${Number(seconds.toFixed(2))}s`
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`
}

export function rulerStepForZoom(pxPerSecond: number, fps = 30): number {
  const framePx = pxPerSecond / fps
  if (framePx >= 20) return 5 / fps
  if (framePx >= 8) return 0.5
  if (pxPerSecond < 30) return 5 * Math.ceil(20 / pxPerSecond)
  if (pxPerSecond < 50) return 2
  return 1
}
