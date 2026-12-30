import { clamp } from './time'
import { clipSpeed, MAX_CLIP_SPEED, MIN_CLIP_SPEED } from './clipSpeed'
import type { TimelineClip } from '../types'

export const SPEED_RAMP_STEP = 0.001
export const SPEED_RAMP_EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const
export type SpeedRampEasing = (typeof SPEED_RAMP_EASINGS)[number]

export interface SpeedPoint {
  sourceTime: number
  speed: number
  easing?: SpeedRampEasing
}

export const SPEED_RAMP_PRESETS: Record<string, Array<{ at: number; speed: number; easing?: SpeedRampEasing }>> = {
  Montage: [
    { at: 0, speed: 2, easing: 'easeInOut' },
    { at: 1, speed: 1, easing: 'linear' },
  ],
  Hero: [
    { at: 0, speed: 0.5, easing: 'easeOut' },
    { at: 0.35, speed: 1, easing: 'easeInOut' },
    { at: 0.7, speed: 2, easing: 'easeIn' },
    { at: 1, speed: 1, easing: 'linear' },
  ],
  Bullet: [
    { at: 0, speed: 2, easing: 'easeIn' },
    { at: 0.4, speed: 0.25, easing: 'easeOut' },
    { at: 0.6, speed: 0.25, easing: 'easeIn' },
    { at: 1, speed: 2, easing: 'linear' },
  ],
}

function isEasing(value: unknown): value is SpeedRampEasing {
  return typeof value === 'string' && (SPEED_RAMP_EASINGS as readonly string[]).includes(value)
}

function ease(t: number, easing: SpeedRampEasing | undefined): number {
  const x = clamp(t, 0, 1)
  if (easing === 'easeIn') return x * x
  if (easing === 'easeOut') return 1 - (1 - x) * (1 - x)
  if (easing === 'easeInOut') return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2
  return x
}

export function sanitizeSpeedCurve(value: unknown, span: number): SpeedPoint[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const maxTime = Number.isFinite(span) && span > 0 ? span : 0
  const points: SpeedPoint[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const point = item as Partial<SpeedPoint>
    if (!Number.isFinite(point.sourceTime) || !Number.isFinite(point.speed)) continue
    points.push({
      sourceTime: clamp(point.sourceTime as number, 0, maxTime),
      speed: clamp(point.speed as number, MIN_CLIP_SPEED, MAX_CLIP_SPEED),
      easing: isEasing(point.easing) ? point.easing : 'linear',
    })
  }
  points.sort((a, b) => a.sourceTime - b.sourceTime)
  const unique: SpeedPoint[] = []
  for (const point of points) {
    const last = unique[unique.length - 1]
    if (last && Math.abs(last.sourceTime - point.sourceTime) < 1e-6) unique[unique.length - 1] = point
    else unique.push(point)
  }
  return unique.length >= 2 ? unique : undefined
}

export function hasSpeedRamp(clip: Pick<TimelineClip, 'speedCurve'>): boolean {
  return Array.isArray(clip.speedCurve) && clip.speedCurve.length >= 2
}

export function speedAtSourceOffset(
  curve: SpeedPoint[] | undefined,
  offset: number,
  fallback: number,
): number {
  if (!curve || curve.length === 0) return fallback
  if (offset <= curve[0].sourceTime) return curve[0].speed
  const last = curve[curve.length - 1]
  if (offset >= last.sourceTime) return last.speed
  for (let i = 0; i < curve.length - 1; i += 1) {
    const a = curve[i]
    const b = curve[i + 1]
    if (offset < a.sourceTime || offset > b.sourceTime) continue
    const span = b.sourceTime - a.sourceTime
    if (span <= 1e-9) return b.speed
    const t = ease((offset - a.sourceTime) / span, a.easing)
    return a.speed + (b.speed - a.speed) * t
  }
  return fallback
}

export function sourceSpanOf(clip: Pick<TimelineClip, 'trimIn' | 'trimOut'>): number {
  return Math.max(0, clip.trimOut - clip.trimIn)
}

export function timelineDurationForClip(clip: Pick<TimelineClip, 'trimIn' | 'trimOut' | 'speed' | 'speedCurve'>): number {
  const span = sourceSpanOf(clip)
  if (!hasSpeedRamp(clip)) return span / clipSpeed(clip)
  const curve = clip.speedCurve
  let timeline = 0
  let source = 0
  while (source < span - 1e-12) {
    const speed = Math.max(MIN_CLIP_SPEED, speedAtSourceOffset(curve, source, clipSpeed(clip)))
    const ds = Math.min(SPEED_RAMP_STEP, span - source)
    timeline += ds / speed
    source += ds
  }
  return timeline
}

export function sourceOffsetAtTimeline(
  clip: Pick<TimelineClip, 'trimIn' | 'trimOut' | 'speed' | 'speedCurve'>,
  localTime: number,
): number {
  const span = sourceSpanOf(clip)
  const local = Math.max(0, localTime)
  if (!hasSpeedRamp(clip)) return Math.min(span, local * clipSpeed(clip))
  const curve = clip.speedCurve
  let timeline = 0
  let source = 0
  while (source < span - 1e-12) {
    const speed = Math.max(MIN_CLIP_SPEED, speedAtSourceOffset(curve, source, clipSpeed(clip)))
    const ds = Math.min(SPEED_RAMP_STEP, span - source)
    const dt = ds / speed
    if (timeline + dt >= local) {
      const remain = local - timeline
      return Math.min(span, source + remain * speed)
    }
    timeline += dt
    source += ds
  }
  return span
}

export function instantSpeedAt(
  clip: Pick<TimelineClip, 'trimIn' | 'trimOut' | 'speed' | 'speedCurve'>,
  localTime: number,
): number {
  if (!hasSpeedRamp(clip)) return clipSpeed(clip)
  const offset = sourceOffsetAtTimeline(clip, localTime)
  return speedAtSourceOffset(clip.speedCurve, offset, clipSpeed(clip))
}

export function presetSpeedCurve(name: keyof typeof SPEED_RAMP_PRESETS, span: number): SpeedPoint[] {
  const preset = SPEED_RAMP_PRESETS[name] ?? SPEED_RAMP_PRESETS.Montage
  return preset.map((point) => ({
    sourceTime: point.at * Math.max(0, span),
    speed: point.speed,
    easing: point.easing ?? 'linear',
  }))
}

export function shiftSpeedCurve(curve: SpeedPoint[] | undefined, delta: number, span: number): SpeedPoint[] | undefined {
  if (!curve) return undefined
  return sanitizeSpeedCurve(
    curve.map((point) => ({ ...point, sourceTime: point.sourceTime - delta })),
    span,
  )
}

export function splitTrimPoints(
  clip: Pick<TimelineClip, 'trimIn' | 'trimOut' | 'speed' | 'speedCurve'>,
  offset: number,
): { leftTrimOut: number; rightTrimIn: number } {
  const source = clip.trimIn + sourceOffsetAtTimeline(clip, offset)
  return { leftTrimOut: source, rightTrimIn: source }
}

export function splitSpeedCurve(
  clip: Pick<TimelineClip, 'trimIn' | 'trimOut' | 'speed' | 'speedCurve'>,
  offset: number,
): { left?: SpeedPoint[]; right?: SpeedPoint[] } {
  if (!hasSpeedRamp(clip) || !clip.speedCurve) return {}
  const cut = sourceOffsetAtTimeline(clip, offset)
  const speed = speedAtSourceOffset(clip.speedCurve, cut, clip.speed ?? 1)
  const left = sanitizeSpeedCurve(
    [
      ...clip.speedCurve.filter((point) => point.sourceTime < cut - 1e-9),
      { sourceTime: cut, speed, easing: 'linear' },
    ],
    cut,
  )
  const rightSpan = sourceSpanOf(clip) - cut
  const right = sanitizeSpeedCurve(
    [
      { sourceTime: 0, speed, easing: 'linear' },
      ...clip.speedCurve
        .filter((point) => point.sourceTime > cut + 1e-9)
        .map((point) => ({ ...point, sourceTime: point.sourceTime - cut })),
    ],
    rightSpan,
  )
  return { left, right }
}
