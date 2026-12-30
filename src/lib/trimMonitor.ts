import type { TimelineClip } from '../types'

export type TrimTool = 'slip' | 'slide' | 'roll' | 'ripple'

export interface TrimMonitorFrames {
  leftTime: number
  rightTime: number
  leftSource: number
  rightSource: number
  offsetFrames: number
  limitMessage: string | null
}

function clipEnd(clip: TimelineClip): number {
  return clip.start + clip.duration
}

export function nearestEditPoint(time: number, clips: TimelineClip[]): number | null {
  const points = clips.flatMap((clip) => [clip.start, clipEnd(clip)])
  if (points.length === 0) return null
  return points.reduce((best, point) => (Math.abs(point - time) < Math.abs(best - time) ? point : best), points[0])
}

export function trimMonitorFrames(options: {
  tool: TrimTool
  clips: TimelineClip[]
  selectedClipId: string | null
  playhead: number
  frameRate: number
  origin?: { trimIn?: number; start?: number; end?: number }
}): TrimMonitorFrames | null {
  const fps = Math.max(1, options.frameRate)
  const selected = options.clips.find((clip) => clip.id === options.selectedClipId) ?? null
  if (options.tool === 'slip') {
    if (!selected) return null
    const offset = options.origin?.trimIn != null ? selected.trimIn - options.origin.trimIn : 0
    return {
      leftTime: selected.start,
      rightTime: clipEnd(selected),
      leftSource: selected.trimIn,
      rightSource: selected.trimOut,
      offsetFrames: Math.round(offset * fps),
      limitMessage: null,
    }
  }
  if (options.tool === 'slide') {
    if (!selected) return null
    const offset = options.origin?.start != null ? selected.start - options.origin.start : 0
    return {
      leftTime: selected.start,
      rightTime: clipEnd(selected),
      leftSource: selected.trimIn,
      rightSource: selected.trimOut,
      offsetFrames: Math.round(offset * fps),
      limitMessage: null,
    }
  }
  const cut = nearestEditPoint(options.playhead, options.clips)
  if (cut == null) return null
  const left = options.clips.find((clip) => Math.abs(clipEnd(clip) - cut) < 1e-4)
  const right = options.clips.find((clip) => Math.abs(clip.start - cut) < 1e-4 && clip.trackId === left?.trackId)
  const offset = options.origin?.end != null ? cut - options.origin.end : 0
  return {
    leftTime: Math.max(0, cut - 1 / fps),
    rightTime: cut,
    leftSource: left ? left.trimOut : cut,
    rightSource: right ? right.trimIn : cut,
    offsetFrames: Math.round(offset * fps),
    limitMessage: null,
  }
}

export function parseFrameDelta(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || !Number.isInteger(value)) return null
  return value
}
