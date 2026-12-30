export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function estimateRemainingMs(elapsedMs: number, progress: number): number | null {
  if (!(progress > 0.02) || !(progress < 1) || elapsedMs <= 0) return null
  return (elapsedMs / progress) * (1 - progress)
}
