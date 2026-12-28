export function rulerTicks(duration: number, minimumStep = 1): number[] {
  const end = Math.ceil(duration + 4)
  const step = Math.max(minimumStep, Math.ceil(end / 1000 / minimumStep) * minimumStep)
  return Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step)
}

/** Ruler label: seconds under a minute, then m:ss. */
export function formatTick(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`
}
