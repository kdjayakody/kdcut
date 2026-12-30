import { clipSpeed } from '../lib/clipSpeed'
import { hasSpeedRamp, sanitizeSpeedCurve, sourceOffsetAtTimeline, splitSpeedCurve, splitTrimPoints, timelineDurationForClip } from '../lib/speedRamp'
import { clampClipVolume, isChannelMode } from '../lib/audioMix'
import { clampFadeDuration, clampFades, sliceFades, supportsVisualFade } from '../lib/fade'
import { snapToFrame } from '../lib/frames'
import { clamp, snapTime } from '../lib/time'
import { splitKeyframes, trimKeyframes, sanitizeKeyframes } from '../lib/keyframes'
import { clampTransitionDuration, clipsAreAdjacent, pruneTransitions } from '../lib/transitions'
import { MIN_CLIP_DURATION, type TimelineClip, type TimelineMarker } from '../types'
import { applyAdvancedCommand, cloneTimeline, inverseTimeline, lockedClipIds } from './advanced'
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
  return cloneTimeline(state)
}

function inverseOf(state: TimelineState): EngineCommand {
  return inverseTimeline(state)
}

function clipOnLockedTrack(state: TimelineState, clipId: string): boolean {
  return lockedClipIds(state, [clipId])
}

function fail(error: string): EngineResult {
  return { ok: false, v: ENGINE_PROTOCOL_VERSION, error }
}

function succeed(timeline: TimelineState, inverse: EngineCommand, message: string | null = null): EngineResult {
  timeline.transitions = pruneTransitions(timeline.transitions, timeline.clips)
  return { ok: true, v: ENGINE_PROTOCOL_VERSION, timeline, inverse, message }
}

function sourceDuration(clip: TimelineClip, source: number | null): number {
  if (clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated' || clip.kind === 'compound') {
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
    const max = clip.kind === 'text' ? 1 : 2
    const min = clip.kind === 'text' ? 0 : -1
    next.x = Number.isFinite(patch.x) ? clamp(patch.x, min, max) : clip.x
  }
  if (patch.y !== undefined) {
    const max = clip.kind === 'text' ? 1 : 2
    const min = clip.kind === 'text' ? 0 : -1
    next.y = Number.isFinite(patch.y) ? clamp(patch.y, min, max) : clip.y
  }
  if (patch.scale !== undefined) {
    next.scale = Number.isFinite(patch.scale) ? clamp(patch.scale, 0.05, 8) : clip.scale
  }
  if (patch.rotation !== undefined) {
    next.rotation = Number.isFinite(patch.rotation) ? patch.rotation : clip.rotation
  }
  if (patch.reversed !== undefined) next.reversed = Boolean(patch.reversed)
  if (patch.preservePitch !== undefined) next.preservePitch = Boolean(patch.preservePitch)
  if (patch.speed !== undefined) {
    const speed = Number.isFinite(patch.speed) ? Math.min(4, Math.max(0.25, patch.speed)) : clipSpeed(clip)
    const span = Math.max(MIN_CLIP_DURATION, clip.trimOut - clip.trimIn)
    next.speed = speed
    next.duration = Math.max(MIN_CLIP_DURATION, span / speed)
  }
  if (patch.speedCurve !== undefined) {
    const span = Math.max(MIN_CLIP_DURATION, next.trimOut - next.trimIn)
    const curve = sanitizeSpeedCurve(patch.speedCurve, span)
    if (curve) next.speedCurve = curve
    else delete next.speedCurve
    next.duration = Math.max(MIN_CLIP_DURATION, timelineDurationForClip(next))
  }
  if (patch.muteEmbeddedAudio !== undefined) next.muteEmbeddedAudio = Boolean(patch.muteEmbeddedAudio)
  if (patch.keyframes !== undefined) next.keyframes = sanitizeKeyframes(patch.keyframes, next.duration)
  if (patch.denoiseLuma !== undefined) next.denoiseLuma = Number.isFinite(patch.denoiseLuma) ? Math.min(1, Math.max(0, patch.denoiseLuma)) : clip.denoiseLuma
  if (patch.denoiseChroma !== undefined) next.denoiseChroma = Number.isFinite(patch.denoiseChroma) ? Math.min(1, Math.max(0, patch.denoiseChroma)) : clip.denoiseChroma
  if (patch.audioDenoise !== undefined) next.audioDenoise = Number.isFinite(patch.audioDenoise) ? Math.min(1, Math.max(0, patch.audioDenoise)) : clip.audioDenoise
  if (patch.normalizeGain !== undefined) next.normalizeGain = Number.isFinite(patch.normalizeGain) ? Math.min(8, Math.max(0, patch.normalizeGain)) : clip.normalizeGain
  if (patch.enhanceScale !== undefined) next.enhanceScale = patch.enhanceScale === 4 ? 4 : patch.enhanceScale === 2 ? 2 : 1
  if (patch.slowMoMode !== undefined) next.slowMoMode = patch.slowMoMode === 'blend' || patch.slowMoMode === 'flow' ? patch.slowMoMode : 'sample'
  if (patch.stabilize !== undefined) next.stabilize = patch.stabilize
  if (patch.stabilizeCache !== undefined) {
    if (patch.stabilizeCache) next.stabilizeCache = patch.stabilizeCache
    else delete next.stabilizeCache
  }
  if (patch.multicamGroupId !== undefined) {
    if (patch.multicamGroupId) next.multicamGroupId = patch.multicamGroupId
    else delete next.multicamGroupId
  }
  if (patch.multicamAngle !== undefined) next.multicamAngle = Number.isFinite(patch.multicamAngle) ? Math.max(0, patch.multicamAngle) : clip.multicamAngle
  if (patch.voice !== undefined) next.voice = patch.voice
  if (patch.linkGroupId !== undefined) {
    if (patch.linkGroupId) next.linkGroupId = patch.linkGroupId
    else delete next.linkGroupId
  }
  if (patch.duration !== undefined) {
    const validDuration = Number.isFinite(patch.duration) ? patch.duration : clip.duration
    const speed = clipSpeed(next)
    const maxDuration = Math.max(MIN_CLIP_DURATION, (sourceLimit - next.trimIn) / speed)
    next.duration = clamp(validDuration, MIN_CLIP_DURATION, maxDuration)
    next.trimOut = next.trimIn + next.duration * speed
  }
  if (patch.trimIn !== undefined || patch.trimOut !== undefined) {
    const rawIn = Number.isFinite(next.trimIn) ? next.trimIn : clip.trimIn
    const rawOut = Number.isFinite(next.trimOut) ? next.trimOut : clip.trimOut
    const limit = patch.trimOut === undefined ? Math.min(sourceLimit, rawOut) : sourceLimit
    const maxTrimIn = Math.max(0, limit - MIN_CLIP_DURATION)
    next.trimIn = clamp(rawIn, 0, maxTrimIn)
    next.trimOut = clamp(rawOut, next.trimIn + MIN_CLIP_DURATION, sourceLimit)
    next.duration = hasSpeedRamp(next) ? timelineDurationForClip(next) : (next.trimOut - next.trimIn) / clipSpeed(next)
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
  const advanced = applyAdvancedCommand(state, command)
  if (advanced) {
    if (advanced.ok) advanced.timeline.transitions = pruneTransitions(advanced.timeline.transitions, advanced.timeline.clips)
    return advanced
  }

  const inverse = inverseOf(state)
  const next = cloneState(state)

  switch (command.type) {
    case 'SplitClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipOnLockedTrack(next, clip.id)) return fail('Track is locked')
      const playhead = next.frameRate === undefined ? command.playhead : snapToFrame(command.playhead, next.frameRate)
      const offset = playhead - clip.start
      const tolerance = Number.EPSILON * Math.max(1, playhead, clip.start + clip.duration) * 2
      if (Math.min(offset, clip.duration - offset) + tolerance < MIN_CLIP_DURATION) {
        return fail(`Each side of the split must be at least ${MIN_CLIP_DURATION} s long.`)
      }
      const hasFades =
        supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
      const splitKeys = splitKeyframes(clip.keyframes, offset, offset, clip.duration - offset, clip)
      const splitTrim = splitTrimPoints(clip, offset)
      const splitCurve = splitSpeedCurve(clip, offset)
      const left: TimelineClip = {
        ...clip,
        duration: offset,
        trimOut: splitTrim.leftTrimOut,
        ...(hasFades ? sliceFades(clip, 0, offset) : {}),
        keyframes: splitKeys.left,
        ...(splitCurve.left ? { speedCurve: splitCurve.left } : {}),
      }
      const right: TimelineClip = {
        ...clip,
        id: command.newClipId,
        start: playhead,
        duration: clip.duration - offset,
        trimIn: splitTrim.rightTrimIn,
        ...(hasFades ? sliceFades(clip, offset, clip.duration) : {}),
        keyframes: splitKeys.right,
        ...(splitCurve.right ? { speedCurve: splitCurve.right } : {}),
      }
      next.clips = next.clips.flatMap((item) => (item.id === clip.id ? [left, right] : [item]))
      return succeed(next, inverse, 'Clip split at playhead')
    }
    case 'TrimClip': {
      if (clipOnLockedTrack(next, command.clipId)) return fail('Track is locked')
      next.clips = next.clips.map((clip) => {
        if (clip.id !== command.clipId) return clip
        const limit = sourceDuration(clip, command.sourceDuration)
        if (command.edge === 'start') {
          const maxStart = clip.start + clip.duration - MIN_CLIP_DURATION
          const speed = clipSpeed(clip)
          const nextStart = clamp(command.time, Math.max(0, clip.start - clip.trimIn / speed), maxStart)
          const delta = nextStart - clip.start
          const nextDuration = clip.duration - delta
          const fades =
            supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
              ? clampFades(clip.fadeIn, clip.fadeOut, nextDuration)
              : undefined
          return {
            ...clip,
            start: nextStart,
            trimIn: hasSpeedRamp(clip) ? clip.trimIn + sourceOffsetAtTimeline(clip, delta) : clip.trimIn + delta * speed,
            duration: nextDuration,
            ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
            keyframes: trimKeyframes(clip.keyframes, 'start', delta, nextDuration, clip),
          }
        }
        const speed = clipSpeed(clip)
        const maxDuration = hasSpeedRamp(clip)
          ? timelineDurationForClip({ ...clip, trimOut: limit })
          : (limit - clip.trimIn) / speed
        const nextEnd = clamp(command.time, clip.start + MIN_CLIP_DURATION, clip.start + maxDuration)
        const duration = nextEnd - clip.start
        const fades =
          supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
            ? clampFades(clip.fadeIn, clip.fadeOut, duration)
            : undefined
        return {
          ...clip,
          duration,
          trimOut: hasSpeedRamp(clip) ? clip.trimIn + sourceOffsetAtTimeline(clip, duration) : clip.trimIn + duration * speed,
          ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
          keyframes: trimKeyframes(clip.keyframes, 'end', 0, duration, clip),
        }
      })
      return succeed(clampPlayhead(next), inverse)
    }
    case 'MoveClip': {
      if (clipOnLockedTrack(next, command.clipId)) return fail('Track is locked')
      if (command.trackId && next.tracks.find((track) => track.id === command.trackId)?.locked) {
        return fail('Track is locked')
      }
      next.clips = next.clips.map((clip) =>
        clip.id === command.clipId
          ? { ...clip, start: Math.max(0, command.start), ...(command.trackId ? { trackId: command.trackId } : {}) }
          : clip,
      )
      return succeed(clampPlayhead(next), inverse)
    }
    case 'MoveClips': {
      if (lockedClipIds(next, command.updates.map((item) => item.id))) return fail('Track is locked')
      const byId = new Map(command.updates.map((item) => [item.id, item]))
      next.clips = next.clips.map((clip) => {
        const update = byId.get(clip.id)
        if (!update) return clip
        return {
          ...clip,
          start: Math.max(0, snapTime(update.start)),
          ...(update.trackId ? { trackId: update.trackId } : {}),
        }
      })
      return succeed(clampPlayhead(next), inverse)
    }
    case 'DeleteClips': {
      if (lockedClipIds(next, command.ids)) return fail('Track is locked')
      const ids = new Set(command.ids)
      next.clips = next.clips.filter((clip) => !ids.has(clip.id))
      return succeed(clampPlayhead(next), inverse)
    }
    case 'AddClip':
      next.clips = [...next.clips, { ...command.clip }]
      return succeed(next, inverse)
    case 'UpdateClip':
      if (clipOnLockedTrack(next, command.clipId)) return fail('Track is locked')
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
    case 'SetPlayhead': {
      const snapped = next.frameRate === undefined ? command.time : snapToFrame(command.time, next.frameRate)
      next.playhead = clamp(snapped, 0, seekLimit(next.clips, next.markers))
      return succeed(next, inverse)
    }
    case 'PasteClips':
    case 'DuplicateClips':
      next.clips = [...next.clips, ...command.clips.map((clip) => ({ ...clip }))]
      return succeed(next, inverse)
    case 'ReplaceTimeline':
      next.clips = command.clips.map((clip) => ({ ...clip }))
      if (command.markers) next.markers = command.markers.map((marker) => ({ ...marker }))
      if (command.playhead !== undefined) next.playhead = command.playhead
      if (command.tracks) next.tracks = command.tracks.map((track) => ({ ...track }))
      if (command.frameRate !== undefined) next.frameRate = command.frameRate
      if (command.inPoint !== undefined) next.inPoint = command.inPoint
      if (command.outPoint !== undefined) next.outPoint = command.outPoint
      if (command.transitions) next.transitions = command.transitions.map((item) => ({ ...item }))
      if (command.sequences) next.sequences = command.sequences.map((sequence) => ({ ...sequence }))
      return succeed(clampPlayhead(next), inverse)
    case 'SetClipKeyframes': {
      if (clipOnLockedTrack(next, command.clipId)) return fail('Track is locked')
      next.clips = next.clips.map((clip) => {
        if (clip.id !== command.clipId) return clip
        if (!command.keyframes) {
          const { keyframes: _cleared, ...rest } = clip
          return rest
        }
        return { ...clip, keyframes: sanitizeKeyframes(command.keyframes, clip.duration) }
      })
      return succeed(next, inverse, 'Updated keyframes')
    }
    case 'AddTransition': {
      const left = next.clips.find((clip) => clip.id === command.transition.leftClipId)
      const right = next.clips.find((clip) => clip.id === command.transition.rightClipId)
      if (!left || !right || !clipsAreAdjacent(left, right)) return fail('Transitions need two adjacent clips on the same track')
      const duration = clampTransitionDuration(left, right, command.transition.duration)
      if (duration <= 0) return fail('Not enough clip length for a transition')
      next.transitions = [
        ...(next.transitions ?? []).filter((item) => item.leftClipId !== left.id || item.rightClipId !== right.id),
        { ...command.transition, trackId: left.trackId, duration },
      ]
      return succeed(next, inverse, 'Added transition')
    }
    case 'UpdateTransition': {
      const current = (next.transitions ?? []).find((item) => item.id === command.id)
      if (!current) return fail('Transition not found')
      const left = next.clips.find((clip) => clip.id === current.leftClipId)
      const right = next.clips.find((clip) => clip.id === current.rightClipId)
      if (!left || !right) return fail('Transition clips are missing')
      next.transitions = (next.transitions ?? []).map((item) => {
        if (item.id !== command.id) return item
        const duration = command.patch.duration !== undefined
          ? clampTransitionDuration(left, right, command.patch.duration)
          : item.duration
        return { ...item, ...command.patch, id: item.id, duration }
      })
      return succeed(next, inverse)
    }
    case 'DeleteTransition':
      next.transitions = (next.transitions ?? []).filter((item) => item.id !== command.id)
      return succeed(next, inverse, 'Removed transition')
    case 'SetClipSpeedCurve': {
      if (clipOnLockedTrack(next, command.clipId)) return fail('Track is locked')
      next.clips = next.clips.map((clip) => {
        if (clip.id !== command.clipId) return clip
        const span = Math.max(MIN_CLIP_DURATION, clip.trimOut - clip.trimIn)
        const curve = sanitizeSpeedCurve(command.speedCurve, span)
        const updated = { ...clip, speedCurve: curve }
        if (!curve) delete updated.speedCurve
        updated.duration = Math.max(MIN_CLIP_DURATION, timelineDurationForClip(updated))
        return updated
      })
      return succeed(clampPlayhead(next), inverse, command.speedCurve ? 'Updated speed ramp' : 'Cleared speed ramp')
    }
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
