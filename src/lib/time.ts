export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, seconds)
  const totalFrames = Math.round(safe * fps)
  const frames = totalFrames % fps
  const totalSeconds = Math.floor(totalFrames / fps)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  const pad = (n: number, width = 2) => n.toString().padStart(width, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, seconds)
  const m = Math.floor(safe / 60)
  const s = Math.floor(safe % 60)
  const ms = Math.floor((safe % 1) * 10)
  return `${m}:${s.toString().padStart(2, '0')}.${ms}`
}

export function snapTime(seconds: number, step = 0.01): number {
  return Math.round(seconds / step) * step
}
