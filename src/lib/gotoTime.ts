import { snapToFrame } from './frames'
import { clamp } from './time'

export type GotoTimeResult =
  | { ok: true; time: number }
  | { ok: false; error: string }

function framesFromParts(parts: number[], fps: number): number | null {
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  const rate = fps > 0 ? fps : 30
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 4) {
    const frames = parts[3]
    if (frames >= Math.round(rate)) return null
    return parts[0] * 3600 + parts[1] * 60 + parts[2] + frames / rate
  }
  return null
}

/** Parse a typed timecode, seconds value, or relative offset such as `+2` or `-10`. */
export function parseGotoTime(
  raw: string,
  options: { playhead: number; duration: number; fps: number },
): GotoTimeResult {
  const text = raw.trim()
  if (!text) return { ok: false, error: 'Enter a time such as 00:00:05:00, 1:30 or +2.' }

  const relative = /^([+-])\s*(\d+(?:\.\d+)?)$/.exec(text)
  let seconds: number | null = null
  if (relative) {
    const amount = Number(relative[2])
    seconds = options.playhead + (relative[1] === '-' ? -amount : amount)
  } else if (/^\d+(?:\.\d+)?$/.test(text)) {
    seconds = Number(text)
  } else if (/^\d+(?::\d+){1,3}$/.test(text)) {
    const parts = text.split(':').map((part) => Number(part))
    seconds = framesFromParts(parts, options.fps)
    if (seconds === null) return { ok: false, error: 'That timecode is not valid.' }
  } else {
    return { ok: false, error: 'That time is not valid. Try 00:00:05:00, 1:30, 12.5 or +2.' }
  }

  if (!Number.isFinite(seconds)) return { ok: false, error: 'That time is not valid.' }
  const snapped = snapToFrame(seconds, options.fps)
  return { ok: true, time: clamp(snapped, 0, Math.max(0, options.duration)) }
}
