import { clampClipVolume, isChannelMode } from '../lib/audioMix'
import { clampFadeDuration, clampFades, sliceFades, supportsVisualFade } from '../lib/fade'
import { clamp, snapTime } from '../lib/time'
import { MIN_CLIP_DURATION, type TimelineClip, type TimelineMarker } from '../types'
import {
  ENGINE_PROTOCOL_VERSION,
  type EngineCommand,
  type EngineQuery,
  type EngineResult,
  type TimelineState,
} from './protocol'

function clipEnd(clip: TimelineClip): number {
  return clip.start + clip.duration
}

export function timelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 1)
}

export function seekLimit(clips: TimelineClip[], markers: TimelineMarker[]): number {
  const markerEnd = markers.reduce((max, marker) => Math.max(max, marker.time), 0)
  return Math.max(timelineDuration(clips), markerEnd)
}

function cloneState(state: TimelineState): TimelineState {
  return {
    clips: state.clips.map((clip) => ({ ...clip })),
    tracks: state.tracks.map((track) => ({ ...track })),
    markers: state.markers.map((marker) => ({ ...marker })),
    playhead: state.playhead,
  }
}

function inverseOf(state: TimelineState): EngineCommand {
  return {
    v: 1,
    type: 'ReplaceTimeline',
    clips: state.clips.map((clip) => ({ ...clip })),
    markers: state.markers.map((marker) => ({ ...marker })),
    playhead: state.playhead,
  }
}

function fail(error: string): EngineResult {
  return { ok: false, v: ENGINE_PROTOCOL_VERSION, error }
}

function succeed(timeline: TimelineState, inverse: EngineCommand, message: string | null = null): EngineResult {
  return { ok: true, v: ENGINE_PROTOCOL_VERSION, timeline, inverse, message }
}

function sourceDuration(clip: TimelineClip, source: number | null): number {
  if (clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated') {
    return Number.POSITIVE_INFINITY
  }
  return source ?? clip.trimOut
}

function clampPlayhead(state: TimelineState): TimelineState {
  const end = timelineDuration(state.clips)
  if (state.playhead >= end) return { ...state, playhead: end }
  return state
}

function applyPatch(clip: TimelineClip, patch: Partial<TimelineClip>, source: number | null): TimelineClip {
  const sourceLimit = sourceDuration(clip, source)
  const next: TimelineClip = { ...clip, ...patch }
  if (patch.start !== undefined) {
    next.start = Number.isFinite(patch.start) ? Math.max(0, patch.start) : clip.start
  }
  if (patch.volume !== undefined) {
    next.volume = Number.isFinite(patch.volume) ? clampClipVolume(patch.volume) : clip.volume
  }
  if (patch.channels !== undefined) {
    if (isChannelMode(patch.channels) && patch.channels !== 'stereo') next.channels = patch.channels
    else if (isChannelMode(patch.channels)) delete next.channels
    else next.channels = clip.channels
  }
  if (patch.opacity !== undefined) {
    next.opacity = Number.isFinite(patch.opacity) ? clamp(patch.opacity, 0, 1) : clip.opacity
  }
  if (patch.fontSize !== undefined) {
    next.fontSize = Number.isFinite(patch.fontSize) ? clamp(patch.fontSize, 12, 160) : clip.fontSize
  }
  if (patch.x !== undefined) {
    next.x = Number.isFinite(patch.x) ? clamp(patch.x, 0, 1) : clip.x
  }
  if (patch.y !== undefined) {
    next.y = Number.isFinite(patch.y) ? clamp(patch.y, 0, 1) : clip.y
  }
  if (patch.duration !== undefined) {
    const validDuration = Number.isFinite(patch.duration) ? patch.duration : clip.duration
    const maxDuration = Math.max(MIN_CLIP_DURATION, sourceLimit - next.trimIn)
    next.duration = clamp(validDuration, MIN_CLIP_DURATION, maxDuration)
    next.trimOut = next.trimIn + next.duration
  }
  if (patch.trimIn !== undefined || patch.trimOut !== undefined) {
    const rawIn = Number.isFinite(next.trimIn) ? next.trimIn : clip.trimIn
    const rawOut = Number.isFinite(next.trimOut) ? next.trimOut : clip.trimOut
    const limit = patch.trimOut === undefined ? Math.min(sourceLimit, rawOut) : sourceLimit
    const maxTrimIn = Math.max(0, limit - MIN_CLIP_DURATION)
    next.trimIn = clamp(rawIn, 0, maxTrimIn)
    next.trimOut = clamp(rawOut, next.trimIn + MIN_CLIP_DURATION, sourceLimit)
    next.duration = next.trimOut - next.trimIn
  }
  const touchesFade =
    patch.fadeIn !== undefined ||
    patch.fadeOut !== undefined ||
    clip.fadeIn !== undefined ||
    clip.fadeOut !== undefined
  if (supportsVisualFade(clip.kind) && touchesFade) {
    if (patch.fadeIn !== undefined) next.fadeInRange = undefined
    if (patch.fadeOut !== undefined) next.fadeOutRange = undefined
    const prevIn = clip.fadeIn ?? 0
    const prevOut = clip.fadeOut ?? 0
    if (patch.fadeIn !== undefined && patch.fadeOut === undefined) {
      const nextIn = clampFadeDuration(Number.isFinite(patch.fadeIn) ? patch.fadeIn : prevIn, next.duration)
      next.fadeIn = nextIn
      next.fadeOut = clampFadeDuration(prevOut, next.duration - nextIn)
    } else if (patch.fadeOut !== undefined && patch.fadeIn === undefined) {
      const nextOut = clampFadeDuration(Number.isFinite(patch.fadeOut) ? patch.fadeOut : prevOut, next.duration)
      next.fadeOut = nextOut
      next.fadeIn = clampFadeDuration(prevIn, next.duration - nextOut)
    } else if (patch.fadeIn !== undefined || patch.fadeOut !== undefined) {
      const rawIn = patch.fadeIn !== undefined && Number.isFinite(patch.fadeIn) ? patch.fadeIn : prevIn
      const rawOut = patch.fadeOut !== undefined && Number.isFinite(patch.fadeOut) ? patch.fadeOut : prevOut
      const clamped = clampFades(rawIn, rawOut, next.duration)
      next.fadeIn = clamped.fadeIn
      next.fadeOut = clamped.fadeOut
    }
  } else if (!supportsVisualFade(clip.kind)) {
    next.fadeIn = clip.fadeIn
    next.fadeOut = clip.fadeOut
  }
  return next
}

export function applyFallbackCommand(state: TimelineState, command: EngineCommand): EngineResult {
  if (command.v !== ENGINE_PROTOCOL_VERSION) {
    return fail(
      `Unsupported engine protocol version ${command.v}; this engine speaks version ${ENGINE_PROTOCOL_VERSION}.`,
    )
  }
  const inverse = inverseOf(state)
  const next = cloneState(state)

  switch (command.type) {
    case 'SplitClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      const offset = command.playhead - clip.start
      const tolerance = Number.EPSILON * Math.max(1, command.playhead, clip.start + clip.duration) * 2
      if (Math.min(offset, clip.duration - offset) + tolerance < MIN_CLIP_DURATION) {
        return fail(`Each side of the split must be at least ${MIN_CLIP_DURATION} s long.`)
      }
      const hasFades =
        supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
      const left: TimelineClip = {
        ...clip,
        duration: offset,
        trimOut: clip.trimIn + offset,
        ...(hasFades ? sliceFades(clip, 0, offset) : {}),
      }
      const right: TimelineClip = {
        ...clip,
        id: command.newClipId,
        start: command.playhead,
        duration: clip.duration - offset,
        trimIn: clip.trimIn + offset,
        ...(hasFades ? sliceFades(clip, offset, clip.duration) : {}),
      }
      next.clips = next.clips.flatMap((item) => (item.id === clip.id ? [left, right] : [item]))
      return succeed(next, inverse, 'Clip split at playhead')
    }
    case 'TrimClip': {
      next.clips = next.clips.map((clip) => {
        if (clip.id !== command.clipId) return clip
        const limit = sourceDuration(clip, command.sourceDuration)
        if (command.edge === 'start') {
          const maxStart = clip.start + clip.duration - MIN_CLIP_DURATION
          const nextStart = clamp(command.time, Math.max(0, clip.start - clip.trimIn), maxStart)
          const delta = nextStart - clip.start
          const nextDuration = clip.duration - delta
          const fades =
            supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
              ? clampFades(clip.fadeIn, clip.fadeOut, nextDuration)
              : undefined
          return {
            ...clip,
            start: nextStart,
            trimIn: clip.trimIn + delta,
            duration: nextDuration,
            ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
          }
        }
        const nextEnd = clamp(command.time, clip.start + MIN_CLIP_DURATION, clip.start + (limit - clip.trimIn))
        const duration = nextEnd - clip.start
        const fades =
          supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
            ? clampFades(clip.fadeIn, clip.fadeOut, duration)
            : undefined
        return {
          ...clip,
          duration,
          trimOut: clip.trimIn + duration,
          ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
        }
      })
      return succeed(clampPlayhead(next), inverse)
    }
    case 'MoveClip': {
      next.clips = next.clips.map((clip) =>
        clip.id === command.clipId ? { ...clip, start: Math.max(0, command.start) } : clip,
      )
      return succeed(clampPlayhead(next), inverse)
    }
    case 'MoveClips': {
      const byId = new Map(command.updates.map((item) => [item.id, Math.max(0, snapTime(item.start))]))
      next.clips = next.clips.map((clip) => {
        const start = byId.get(clip.id)
        return start === undefined ? clip : { ...clip, start }
      })
      return succeed(clampPlayhead(next), inverse)
    }
    case 'DeleteClips': {
      const ids = new Set(command.ids)
      next.clips = next.clips.filter((clip) => !ids.has(clip.id))
      return succeed(clampPlayhead(next), inverse)
    }
    case 'AddClip':
      next.clips = [...next.clips, { ...command.clip }]
      return succeed(next, inverse)
    case 'UpdateClip':
      next.clips = next.clips.map((clip) =>
        clip.id === command.clipId ? applyPatch(clip, command.patch, command.sourceDuration) : clip,
      )
      return succeed(clampPlayhead(next), inverse)
    case 'SetClipFade':
      next.clips = next.clips.map((clip) => {
        if (clip.id !== command.clipId || !supportsVisualFade(clip.kind)) return clip
        const prevIn = clip.fadeIn ?? 0
        const prevOut = clip.fadeOut ?? 0
        if (command.edge === 'in') {
          const nextIn = clampFadeDuration(command.seconds, Math.max(0, clip.duration - prevOut))
          if (nextIn === prevIn && clip.fadeIn !== undefined) return clip
          return { ...clip, fadeInRange: undefined, fadeIn: nextIn }
        }
        const nextOut = clampFadeDuration(command.seconds, Math.max(0, clip.duration - prevIn))
        if (nextOut === prevOut && clip.fadeOut !== undefined) return clip
        return { ...clip, fadeOutRange: undefined, fadeOut: nextOut }
      })
      return succeed(next, inverse)
    case 'SetClipLabelColor': {
      const ids = new Set(command.ids)
      next.clips = next.clips.map((clip) => {
        if (!ids.has(clip.id)) return clip
        if (command.color === null) {
          const { labelColor: _cleared, ...rest } = clip
          return rest
        }
        return { ...clip, labelColor: command.color }
      })
      return succeed(clampPlayhead(next), inverse)
    }
    case 'AddMarker':
      next.markers = [...next.markers, { ...command.marker }].sort((a, b) => a.time - b.time)
      return succeed(next, inverse)
    case 'UpdateMarker':
      next.markers = next.markers
        .map((marker) => {
          if (marker.id !== command.id) return marker
          const updated = { ...marker, ...command.patch, id: marker.id }
          if (command.patch.time !== undefined && Number.isFinite(command.patch.time)) {
            updated.time = Math.max(0, snapTime(command.patch.time))
          }
          return updated
        })
        .sort((a, b) => a.time - b.time)
      return succeed(next, inverse)
    case 'DeleteMarker':
      next.markers = next.markers.filter((marker) => marker.id !== command.id)
      return succeed(next, inverse)
    case 'SetPlayhead':
      next.playhead = clamp(command.time, 0, seekLimit(next.clips, next.markers))
      return succeed(next, inverse)
    case 'PasteClips':
    case 'DuplicateClips':
      next.clips = [...next.clips, ...command.clips.map((clip) => ({ ...clip }))]
      return succeed(next, inverse)
    case 'ReplaceTimeline':
      next.clips = command.clips.map((clip) => ({ ...clip }))
      if (command.markers) next.markers = command.markers.map((marker) => ({ ...marker }))
      if (command.playhead !== undefined) next.playhead = command.playhead
      return succeed(clampPlayhead(next), inverse)
    default:
      return fail('Unknown command')
  }
}

export function queryFallback(state: TimelineState, query: EngineQuery) {
  if (query.v !== ENGINE_PROTOCOL_VERSION) {
    return {
      ok: false as const,
      v: ENGINE_PROTOCOL_VERSION,
      error: `Unsupported engine protocol version ${query.v}; this engine speaks version ${ENGINE_PROTOCOL_VERSION}.`,
    }
  }
  if (query.type === 'TimelineSnapshot') {
    return { ok: true as const, v: ENGINE_PROTOCOL_VERSION, timeline: cloneState(state) }
  }
  if (query.type === 'Duration') {
    return {
      ok: true as const,
      v: ENGINE_PROTOCOL_VERSION,
      duration: timelineDuration(state.clips),
      seekLimit: seekLimit(state.clips, state.markers),
    }
  }
  const clip =
    [...state.clips]
      .reverse()
      .find((item) => {
        if (query.trackId && item.trackId !== query.trackId) return false
        return query.time >= item.start && query.time < item.start + item.duration
      }) ?? null
  return { ok: true as const, v: ENGINE_PROTOCOL_VERSION, clip }
}
