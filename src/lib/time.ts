export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, seconds)
  const rate = fps > 0 ? fps : 30
  const whole = Math.max(1, Math.round(rate))
  const totalFrames = Math.round(safe * rate)
  const frames = totalFrames % whole
  const totalSeconds = Math.floor(totalFrames / whole)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  const pad = (n: number, width = 2) => n.toString().padStart(width, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`
}

export function formatDuration(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10)
  const m = Math.floor(tenths / 600)
  const s = Math.floor(tenths / 10) % 60
  return `${m}:${s.toString().padStart(2, '0')}.${tenths % 10}`
}

export function snapTime(seconds: number, step = 0.01): number {
  return Math.round(seconds / step) * step
}
