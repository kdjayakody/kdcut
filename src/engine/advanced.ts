import { applyClipAttributes, type ClipAttributes } from '../lib/clipAttrs'
import { clampFades, supportsVisualFade } from '../lib/fade'
import { minClipDuration, normalizeClipTimes, normalizeFrameRate, snapToFrame } from '../lib/frames'
import { clamp } from '../lib/time'
import { clipCrop, clipFit, clipRotation, clipScale } from '../lib/transform'
import { clipSpeed } from '../lib/clipSpeed'
import { splitTrimPoints } from '../lib/speedRamp'
import { pruneUnusedSequences, sequenceDuration, wouldNestInsideSelf } from '../lib/compound'
import { MIN_CLIP_DURATION, type TimelineClip, type Track } from '../types'
import type { EngineCommand, EngineResult, TimelineState } from './protocol'
import { ENGINE_PROTOCOL_VERSION } from './protocol'

function fail(error: string): EngineResult {
  return { ok: false, v: ENGINE_PROTOCOL_VERSION, error }
}

function succeed(timeline: TimelineState, inverse: EngineCommand, message: string | null = null): EngineResult {
  return { ok: true, v: ENGINE_PROTOCOL_VERSION, timeline, inverse, message }
}

function cloneClip(clip: TimelineClip): TimelineClip {
  return {
    ...clip,
    crop: clip.crop ? { ...clip.crop } : undefined,
  }
}

export function cloneTimeline(state: TimelineState): TimelineState {
  return {
    clips: state.clips.map(cloneClip),
    tracks: state.tracks.map((track) => ({ ...track })),
    markers: state.markers.map((marker) => ({ ...marker })),
    transitions: (state.transitions ?? []).map((item) => ({ ...item })),
    playhead: state.playhead,
    ...(state.frameRate !== undefined ? { frameRate: state.frameRate } : {}),
    ...(state.inPoint !== undefined ? { inPoint: state.inPoint } : {}),
    ...(state.outPoint !== undefined ? { outPoint: state.outPoint } : {}),
    ...(state.sequences && state.sequences.length > 0 ? { sequences: state.sequences.map((sequence) => ({ ...sequence, clips: sequence.clips.map(cloneClip), tracks: sequence.tracks.map((track) => ({ ...track })) })) } : {}),
  }
}

export function inverseTimeline(state: TimelineState): EngineCommand {
  return {
    v: 1,
    type: 'ReplaceTimeline',
    clips: state.clips.map(cloneClip),
    markers: state.markers.map((marker) => ({ ...marker })),
    transitions: (state.transitions ?? []).map((item) => ({ ...item })),
    playhead: state.playhead,
    tracks: state.tracks.map((track) => ({ ...track })),
    ...(state.frameRate !== undefined ? { frameRate: state.frameRate } : {}),
    ...(state.inPoint !== undefined ? { inPoint: state.inPoint } : {}),
    ...(state.outPoint !== undefined ? { outPoint: state.outPoint } : {}),
    ...(state.sequences && state.sequences.length > 0 ? { sequences: state.sequences.map((sequence) => ({ ...sequence })) } : {}),
  }
}

function clipEnd(clip: TimelineClip): number {
  return clip.start + clip.duration
}

function trackById(state: TimelineState, trackId: string): Track | undefined {
  return state.tracks.find((track) => track.id === trackId)
}

function trackLocked(state: TimelineState, trackId: string): boolean {
  return Boolean(trackById(state, trackId)?.locked)
}

function clipLocked(state: TimelineState, clip: TimelineClip): boolean {
  return trackLocked(state, clip.trackId)
}

function sourceDuration(clip: TimelineClip, source: number | null): number {
  if (clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated' || clip.kind === 'compound') {
    return Number.POSITIVE_INFINITY
  }
  return source ?? clip.trimOut
}

function maybeSnap(state: TimelineState, time: number): number {
  if (state.frameRate === undefined) return time
  return snapToFrame(time, state.frameRate)
}

function minDuration(state: TimelineState): number {
  return state.frameRate === undefined ? MIN_CLIP_DURATION : minClipDuration(state.frameRate)
}

function compatibleTrack(clip: TimelineClip, track: Track): boolean {
  if (clip.kind === 'audio') return track.kind === 'audio'
  if (clip.kind === 'text') return track.kind === 'text'
  return track.kind === 'video'
}

function nextTrackName(tracks: Track[], kind: Track['kind']): string {
  const count = tracks.filter((track) => track.kind === kind).length + 1
  if (kind === 'video') return `V${count}  Video / Image`
  if (kind === 'text') return `T${count}  Text Overlay`
  return `A${count}  Audio`
}

function shiftClipsAfter(clips: TimelineClip[], trackId: string, from: number, delta: number, except: Set<string>): TimelineClip[] {
  return clips.map((clip) => {
    if (clip.trackId !== trackId || except.has(clip.id) || clip.start + 1e-9 < from) return clip
    return { ...clip, start: Math.max(0, clip.start + delta) }
  })
}

function splitClipAt(
  clip: TimelineClip,
  time: number,
  newId: string,
  minDur: number,
): [TimelineClip, TimelineClip] | null {
  const offset = time - clip.start
  if (offset < minDur || clip.duration - offset < minDur) return null
  const hasFades = supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
  const left: TimelineClip = {
    ...cloneClip(clip),
    duration: offset,
    trimOut: splitTrimPoints(clip, offset).leftTrimOut,
  }
  const right: TimelineClip = {
    ...cloneClip(clip),
    id: newId,
    start: time,
    duration: clip.duration - offset,
    trimIn: splitTrimPoints(clip, offset).rightTrimIn,
  }
  if (hasFades) {
    const leftFades = clampFades(clip.fadeIn, 0, offset)
    left.fadeIn = leftFades.fadeIn
    left.fadeOut = 0
    const rightFades = clampFades(0, clip.fadeOut, clip.duration - offset)
    right.fadeIn = 0
    right.fadeOut = rightFades.fadeOut
  }
  return [left, right]
}

function overwriteRange(
  clips: TimelineClip[],
  incoming: TimelineClip,
  newClipIds: string[],
  minDur: number,
): TimelineClip[] | string {
  const start = incoming.start
  const end = incoming.start + incoming.duration
  const next: TimelineClip[] = []
  let idIndex = 0
  for (const clip of clips) {
    if (clip.trackId !== incoming.trackId) {
      next.push(clip)
      continue
    }
    const clipStop = clipEnd(clip)
    if (clipStop <= start + 1e-9 || clip.start >= end - 1e-9) {
      next.push(clip)
      continue
    }
    if (clip.start >= start - 1e-9 && clipStop <= end + 1e-9) {
      continue
    }
    if (clip.start < start && clipStop > end) {
      const leftId = newClipIds[idIndex++]
      const rightId = newClipIds[idIndex++]
      if (!leftId || !rightId) return 'Overwrite needs extra clip ids'
      const left = splitClipAt(clip, start, rightId, minDur)
      if (!left) return 'Overwrite would leave a clip shorter than the minimum duration'
      const right = splitClipAt(left[1], end, rightId, minDur)
      if (!right) return 'Overwrite would leave a clip shorter than the minimum duration'
      next.push(left[0], { ...right[1], id: rightId })
      continue
    }
    if (clip.start < start && clipStop > start) {
      const trimmedDuration = start - clip.start
      if (trimmedDuration < minDur) continue
      next.push({
        ...clip,
        duration: trimmedDuration,
        trimOut: clip.trimIn + trimmedDuration * clipSpeed(clip),
      })
      continue
    }
    if (clip.start < end && clipStop > end) {
      const delta = end - clip.start
      const duration = clipStop - end
      if (duration < minDur) continue
      next.push({
        ...clip,
        start: end,
        duration,
        trimIn: clip.trimIn + delta * clipSpeed(clip),
      })
    }
  }
  next.push(cloneClip(incoming))
  return next
}

function neighbors(clips: TimelineClip[], clip: TimelineClip): { prev: TimelineClip | null; next: TimelineClip | null } {
  const same = clips
    .filter((item) => item.trackId === clip.trackId)
    .sort((a, b) => a.start - b.start)
  const index = same.findIndex((item) => item.id === clip.id)
  return {
    prev: index > 0 ? same[index - 1] : null,
    next: index >= 0 && index < same.length - 1 ? same[index + 1] : null,
  }
}

export function applyAdvancedCommand(state: TimelineState, command: EngineCommand): EngineResult | null {
  const inverse = inverseTimeline(state)
  const next = cloneTimeline(state)
  const minDur = minDuration(state)

  switch (command.type) {
    case 'AddTrack': {
      if (next.tracks.some((track) => track.id === command.track.id)) return fail('Track already exists')
      const track = {
        ...command.track,
        name: command.track.name || nextTrackName(next.tracks, command.track.kind),
      }
      next.tracks = [...next.tracks, track]
      return succeed(next, inverse, `Added ${track.name}`)
    }
    case 'RemoveTrack': {
      const track = trackById(next, command.trackId)
      if (!track) return fail('Track not found')
      if (next.tracks.filter((item) => item.kind === track.kind).length <= 1) {
        return fail('Keep at least one track of each kind')
      }
      if (next.clips.some((clip) => clip.trackId === command.trackId)) {
        return fail('Remove clips from the track before deleting it')
      }
      next.tracks = next.tracks.filter((item) => item.id !== command.trackId)
      return succeed(next, inverse, `Removed ${track.name}`)
    }
    case 'ReorderTracks': {
      if (command.trackIds.length !== next.tracks.length) return fail('Track order is incomplete')
      const byId = new Map(next.tracks.map((track) => [track.id, track]))
      const ordered: Track[] = []
      for (const id of command.trackIds) {
        const track = byId.get(id)
        if (!track) return fail('Track not found')
        ordered.push(track)
      }
      next.tracks = ordered
      return succeed(next, inverse, 'Reordered tracks')
    }
    case 'UpdateTrack': {
      const track = trackById(next, command.trackId)
      if (!track) return fail('Track not found')
      next.tracks = next.tracks.map((item) => {
        if (item.id !== command.trackId) return item
        const updated = { ...item, ...command.patch, id: item.id, kind: item.kind }
        if (command.patch.muted !== undefined) updated.muted = Boolean(command.patch.muted)
        if (command.patch.solo !== undefined) updated.solo = Boolean(command.patch.solo)
        if (command.patch.locked !== undefined) updated.locked = Boolean(command.patch.locked)
        if (command.patch.hidden !== undefined) updated.hidden = Boolean(command.patch.hidden)
        if (typeof command.patch.name === 'string' && command.patch.name.trim()) updated.name = command.patch.name.trim()
        return updated
      })
      return succeed(next, inverse)
    }
    case 'RippleDelete': {
      const ids = new Set(command.ids)
      const removing = next.clips.filter((clip) => ids.has(clip.id))
      if (removing.some((clip) => clipLocked(next, clip))) return fail('Track is locked')
      const byTrack = new Map<string, TimelineClip[]>()
      for (const clip of removing) {
        const list = byTrack.get(clip.trackId) ?? []
        list.push(clip)
        byTrack.set(clip.trackId, list)
      }
      next.clips = next.clips.filter((clip) => !ids.has(clip.id))
      for (const [trackId, clips] of byTrack) {
        const ordered = [...clips].sort((a, b) => b.start - a.start)
        for (const clip of ordered) {
          next.clips = shiftClipsAfter(next.clips, trackId, clip.start + clip.duration, -clip.duration, ids)
        }
      }
      return succeed(next, inverse, 'Ripple deleted clips')
    }
    case 'RippleTrim': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      const beforeEnd = clipEnd(clip)
      const limit = sourceDuration(clip, command.sourceDuration)
      let updated = clip
      if (command.edge === 'start') {
        const maxStart = clip.start + clip.duration - minDur
        const nextStart = clamp(maybeSnap(state, command.time), Math.max(0, clip.start - clip.trimIn), maxStart)
        const delta = nextStart - clip.start
        updated = {
          ...clip,
          start: nextStart,
          trimIn: clip.trimIn + delta * clipSpeed(clip),
          duration: clip.duration - delta,
        }
      } else {
        const nextEnd = clamp(maybeSnap(state, command.time), clip.start + minDur, clip.start + (limit - clip.trimIn) / clipSpeed(clip))
        updated = {
          ...clip,
          duration: nextEnd - clip.start,
          trimOut: clip.trimIn + (nextEnd - clip.start) * clipSpeed(clip),
        }
      }
      if (supportsVisualFade(updated.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)) {
        const fades = clampFades(clip.fadeIn, clip.fadeOut, updated.duration)
        updated = { ...updated, fadeIn: fades.fadeIn, fadeOut: fades.fadeOut }
      }
      const delta = clipEnd(updated) - beforeEnd
      next.clips = next.clips.map((item) => (item.id === clip.id ? updated : item))
      if (command.edge === 'end' && Math.abs(delta) > 1e-9) {
        next.clips = shiftClipsAfter(next.clips, clip.trackId, beforeEnd, delta, new Set([clip.id]))
      }
      return succeed(next, inverse)
    }
    case 'CloseGap': {
      if (trackLocked(next, command.trackId)) return fail('Track is locked')
      const time = maybeSnap(state, command.time)
      const later = next.clips
        .filter((clip) => clip.trackId === command.trackId && clip.start >= time - 1e-9)
        .sort((a, b) => a.start - b.start)
      if (later.length === 0) return fail('No gap to close')
      const previous = next.clips
        .filter((clip) => clip.trackId === command.trackId && clipEnd(clip) <= time + 1e-9)
        .reduce((max, clip) => Math.max(max, clipEnd(clip)), 0)
      const gap = later[0].start - previous
      if (gap <= 1e-6) return fail('No gap to close')
      next.clips = next.clips.map((clip) =>
        clip.trackId === command.trackId && clip.start >= later[0].start - 1e-9
          ? { ...clip, start: clip.start - gap }
          : clip,
      )
      return succeed(next, inverse, 'Closed gap')
    }
    case 'SetClipTransform': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      next.clips = next.clips.map((item) => {
        if (item.id !== clip.id) return item
        const patched = { ...item, ...command.patch }
        if (command.patch.scale !== undefined) patched.scale = clipScale(patched)
        if (command.patch.rotation !== undefined) patched.rotation = clipRotation(patched)
        if (command.patch.fit !== undefined) patched.fit = clipFit(patched)
        if (command.patch.crop !== undefined) patched.crop = clipCrop(patched)
        if (command.patch.x !== undefined) patched.x = clamp(command.patch.x, -1, 2)
        if (command.patch.y !== undefined) patched.y = clamp(command.patch.y, -1, 2)
        return patched
      })
      return succeed(next, inverse)
    }
    case 'ResetClipTransform': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      next.clips = next.clips.map((item) => {
        if (item.id !== clip.id) return item
        const { scale: _s, rotation: _r, crop: _c, fit: _f, ...rest } = item
        return { ...rest, x: item.kind === 'text' ? item.x : 0.5, y: item.kind === 'text' ? item.y : 0.5 }
      })
      return succeed(next, inverse, 'Reset transform')
    }
    case 'ReverseClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clip.kind !== 'video' && clip.kind !== 'audio') return fail('Only video and audio clips can be reversed')
      if (clipLocked(next, clip)) return fail('Track is locked')
      next.clips = next.clips.map((item) => (item.id === clip.id ? { ...item, reversed: command.reversed } : item))
      return succeed(next, inverse, command.reversed ? 'Reversed clip' : 'Restored forward playback')
    }
    case 'DetachAudio': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clip.kind !== 'video') return fail('Only video clips can detach audio')
      if (clipLocked(next, clip)) return fail('Track is locked')
      if (clip.muteEmbeddedAudio) return fail('Audio is already detached')
      const audioTrack = next.tracks.find((track) => track.kind === 'audio' && !track.locked)
      if (!audioTrack) return fail('Add an unlocked audio track first')
      const audioClip = {
        ...cloneClip(command.audioClip),
        trackId: command.audioClip.trackId || audioTrack.id,
        kind: 'audio' as const,
        start: clip.start,
        duration: clip.duration,
        trimIn: clip.trimIn,
        trimOut: clip.trimOut,
        assetId: clip.assetId,
        reversed: clip.reversed,
        linkGroupId: command.linkGroupId,
      }
      next.clips = next.clips.map((item) =>
        item.id === clip.id
          ? { ...item, muteEmbeddedAudio: true, volume: 0, linkGroupId: command.linkGroupId ?? item.linkGroupId }
          : item,
      )
      next.clips.push(audioClip)
      return succeed(next, inverse, 'Detached audio')
    }
    case 'RestoreAudio': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (!clip.muteEmbeddedAudio) return fail('Audio is not detached')
      if (clipLocked(next, clip)) return fail('Track is locked')
      next.clips = next.clips
        .filter((item) => !(item.kind === 'audio' && item.linkGroupId && item.linkGroupId === clip.linkGroupId && item.assetId === clip.assetId))
        .map((item) => (item.id === clip.id ? { ...item, muteEmbeddedAudio: false, volume: item.volume || 1 } : item))
      return succeed(next, inverse, 'Restored audio')
    }
    case 'LinkClips': {
      if (command.ids.length < 2) return fail('Select at least two clips to link')
      const ids = new Set(command.ids)
      if (next.clips.filter((clip) => ids.has(clip.id)).some((clip) => clipLocked(next, clip))) {
        return fail('Track is locked')
      }
      next.clips = next.clips.map((clip) => (ids.has(clip.id) ? { ...clip, linkGroupId: command.linkGroupId } : clip))
      return succeed(next, inverse, 'Linked clips')
    }
    case 'UnlinkClips': {
      const ids = new Set(command.ids)
      const groups = new Set(
        next.clips.filter((clip) => ids.has(clip.id) && clip.linkGroupId).map((clip) => clip.linkGroupId as string),
      )
      next.clips = next.clips.map((clip) => {
        if (!clip.linkGroupId) return clip
        if (ids.has(clip.id) || groups.has(clip.linkGroupId)) {
          const { linkGroupId: _removed, ...rest } = clip
          return rest
        }
        return clip
      })
      return succeed(next, inverse, 'Unlinked clips')
    }
    case 'InsertClip': {
      const track = trackById(next, command.clip.trackId)
      if (!track) return fail('Track not found')
      if (track.locked) return fail('Track is locked')
      if (!compatibleTrack(command.clip, track)) return fail('Clip kind does not match the track')
      const clip = { ...cloneClip(command.clip), start: maybeSnap(state, command.clip.start) }
      const splitIds = command.newClipIds ?? []
      let splitIndex = 0
      const prepared: TimelineClip[] = []
      for (const item of next.clips) {
        if (item.trackId !== clip.trackId) {
          prepared.push(item)
          continue
        }
        const end = clipEnd(item)
        if (item.start + 1e-9 < clip.start && end > clip.start + 1e-9) {
          const newId = splitIds[splitIndex] ?? `${item.id}__ins`
          splitIndex += 1
          const parts = splitClipAt(item, clip.start, newId, minDur)
          if (parts) {
            prepared.push(parts[0], parts[1])
            continue
          }
        }
        prepared.push(item)
      }
      next.clips = shiftClipsAfter(prepared, clip.trackId, clip.start, clip.duration, new Set())
      next.clips.push(clip)
      return succeed(next, inverse, 'Inserted clip')
    }
    case 'OverwriteClip': {
      const track = trackById(next, command.clip.trackId)
      if (!track) return fail('Track not found')
      if (track.locked) return fail('Track is locked')
      const clip = { ...cloneClip(command.clip), start: maybeSnap(state, command.clip.start) }
      const overwritten = overwriteRange(next.clips, clip, command.newClipIds, minDur)
      if (typeof overwritten === 'string') return fail(overwritten)
      next.clips = overwritten
      return succeed(next, inverse, 'Overwrote timeline')
    }
    case 'AppendClip': {
      const track = trackById(next, command.clip.trackId)
      if (!track) return fail('Track not found')
      if (track.locked) return fail('Track is locked')
      const end = next.clips
        .filter((clip) => clip.trackId === command.clip.trackId)
        .reduce((max, clip) => Math.max(max, clipEnd(clip)), 0)
      next.clips.push({ ...cloneClip(command.clip), start: maybeSnap(state, end) })
      return succeed(next, inverse, 'Appended clip')
    }
    case 'SlipClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      const limit = sourceDuration(clip, command.sourceDuration)
      const maxIn = Math.max(0, limit - clip.duration)
      const nextIn = clamp(clip.trimIn + command.delta, 0, maxIn)
      next.clips = next.clips.map((item) =>
        item.id === clip.id ? { ...item, trimIn: nextIn, trimOut: nextIn + clip.duration } : item,
      )
      return succeed(next, inverse)
    }
    case 'SlideClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      const { prev, next: following } = neighbors(next.clips, clip)
      if (!prev || !following) return fail('Slide needs clips on both sides')
      const delta = maybeSnap(state, command.start) - clip.start
      const prevLimit = sourceDuration(prev, command.sourceDurations[prev.id] ?? null)
      const prevDuration = prev.duration + delta
      const nextDuration = following.duration - delta
      if (prevDuration < minDur || nextDuration < minDur) return fail('Slide would shrink a clip below the minimum duration')
      if (prev.trimIn + prevDuration > prevLimit + 1e-9) return fail('Slide exceeds the previous clip source')
      if (following.trimIn + delta < -1e-9) return fail('Slide exceeds the next clip source')
      next.clips = next.clips.map((item) => {
        if (item.id === prev.id) {
          return { ...item, duration: prevDuration, trimOut: item.trimIn + prevDuration * clipSpeed(item) }
        }
        if (item.id === clip.id) return { ...item, start: clip.start + delta }
        if (item.id === following.id) {
          return {
            ...item,
            start: following.start + delta,
            duration: nextDuration,
            trimIn: following.trimIn + delta * clipSpeed(following),
          }
        }
        return item
      })
      return succeed(next, inverse)
    }
    case 'RollTrim': {
      const left = next.clips.find((item) => item.id === command.leftClipId)
      const right = next.clips.find((item) => item.id === command.rightClipId)
      if (!left || !right) return fail('Clip not found')
      if (left.trackId !== right.trackId) return fail('Roll needs two clips on the same track')
      if (clipLocked(next, left) || clipLocked(next, right)) return fail('Track is locked')
      if (Math.abs(clipEnd(left) - right.start) > 1e-4) return fail('Roll needs adjacent clips')
      const time = maybeSnap(state, command.time)
      const leftLimit = sourceDuration(left, command.sourceDurations[left.id] ?? null)
      const rightLimit = sourceDuration(right, command.sourceDurations[right.id] ?? null)
      const leftDuration = time - left.start
      const rightDuration = clipEnd(right) - time
      if (leftDuration < minDur || rightDuration < minDur) return fail('Roll would shrink a clip below the minimum duration')
      if (left.trimIn + leftDuration > leftLimit + 1e-9) return fail('Roll exceeds the left clip source')
      const rightDelta = time - right.start
      if (right.trimIn + rightDelta < -1e-9 || right.trimOut > rightLimit + 1e-9) {
        return fail('Roll exceeds the right clip source')
      }
      next.clips = next.clips.map((item) => {
        if (item.id === left.id) return { ...item, duration: leftDuration, trimOut: item.trimIn + leftDuration * clipSpeed(item) }
        if (item.id === right.id) {
          return {
            ...item,
            start: time,
            duration: rightDuration,
            trimIn: right.trimIn + rightDelta * clipSpeed(right),
          }
        }
        return item
      })
      return succeed(next, inverse)
    }
    case 'PasteAttributes': {
      const ids = new Set(command.ids)
      if (next.clips.filter((clip) => ids.has(clip.id)).some((clip) => clipLocked(next, clip))) {
        return fail('Track is locked')
      }
      next.clips = next.clips.map((clip) => (ids.has(clip.id) ? applyClipAttributes(clip, command.attributes) : clip))
      return succeed(next, inverse, 'Pasted clip attributes')
    }
    case 'SetFrameRate': {
      const frameRate = normalizeFrameRate(command.frameRate)
      next.frameRate = frameRate
      next.clips = next.clips.map((clip) => normalizeClipTimes(clip, frameRate))
      next.playhead = snapToFrame(next.playhead, frameRate)
      if (next.inPoint != null) next.inPoint = snapToFrame(next.inPoint, frameRate)
      if (next.outPoint != null) next.outPoint = snapToFrame(next.outPoint, frameRate)
      return succeed(next, inverse, `Set frame rate to ${frameRate} fps`)
    }
    case 'SetInOut': {
      const fps = next.frameRate
      const inn = command.inPoint == null ? null : (fps ? snapToFrame(command.inPoint, fps) : command.inPoint)
      const out = command.outPoint == null ? null : (fps ? snapToFrame(command.outPoint, fps) : command.outPoint)
      if (inn != null && out != null && out <= inn) return fail('Out point must be after the in point')
      next.inPoint = inn
      next.outPoint = out
      return succeed(next, inverse, 'Updated in and out points')
    }
    case 'ClearInOut':
      delete next.inPoint
      delete next.outPoint
      return succeed(next, inverse, 'Cleared in and out points')
    case 'NormalizeFrames': {
      const fps = next.frameRate ?? 30
      next.frameRate = fps
      next.clips = next.clips.map((clip) => normalizeClipTimes(clip, fps))
      next.markers = next.markers.map((marker) => ({ ...marker, time: snapToFrame(marker.time, fps) }))
      next.playhead = snapToFrame(next.playhead, fps)
      return succeed(next, inverse)
    }
    case 'NumericTrim': {
      const fps = next.frameRate ?? 30
      const delta = command.frames / Math.max(1, fps)
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip) return fail('Clip not found')
      if (clipLocked(next, clip)) return fail('Track is locked')
      if (command.tool === 'slip') {
        const slipped = applyAdvancedCommand(next, {
          v: 1, type: 'SlipClip', clipId: clip.id, delta, sourceDuration: command.sourceDuration,
        })
        if (!slipped) return fail('Slip failed')
        if (!slipped.ok) return slipped
        const after = slipped.timeline.clips.find((item) => item.id === clip.id)
        const applied = after ? after.trimIn - clip.trimIn : 0
        const message = Math.abs(applied - delta) > 1e-6
          ? 'Trim stopped at the start or end of the source media'
          : null
        return succeed(slipped.timeline, inverse, message)
      }
      if (command.tool === 'slide') {
        const slid = applyAdvancedCommand(next, {
          v: 1, type: 'SlideClip', clipId: clip.id, start: clip.start + delta, sourceDurations: command.sourceDurations ?? {},
        })
        if (!slid) return fail('Slide failed')
        if (!slid.ok) return fail(slid.error)
        return succeed(slid.timeline, inverse)
      }
      if (command.tool === 'roll') {
        const right = next.clips
          .filter((item) => item.trackId === clip.trackId && item.start >= clip.start + clip.duration - 1e-4 && item.id !== clip.id)
          .sort((a, b) => a.start - b.start)[0]
        if (!right) return fail('Roll needs an adjacent clip')
        const rolled = applyAdvancedCommand(next, {
          v: 1,
          type: 'RollTrim',
          leftClipId: clip.id,
          rightClipId: right.id,
          time: clip.start + clip.duration + delta,
          sourceDurations: command.sourceDurations ?? {},
        })
        if (!rolled) return fail('Roll failed')
        if (!rolled.ok) return fail(rolled.error)
        return succeed(rolled.timeline, inverse)
      }
      const trimmed = applyAdvancedCommand(next, {
        v: 1,
        type: 'RippleTrim',
        clipId: clip.id,
        edge: 'end',
        time: clip.start + clip.duration + delta,
        sourceDuration: command.sourceDuration,
      })
      if (!trimmed) return fail('Ripple trim failed')
      if (!trimmed.ok) return fail(trimmed.error)
      return succeed(trimmed.timeline, inverse)
    }
    case 'SplitClipAtTimes': {
      const origin = next.clips.find((item) => item.id === command.clipId)
      if (origin && clipLocked(next, origin)) return fail('Track is locked')
      if (!origin) return fail('Clip not found')
      const times = [...command.times].sort((a, b) => b - a)
      for (let i = 0; i < times.length; i += 1) {
        const time = times[i]
        const target = next.clips.find((item) => item.trackId === origin.trackId && time > item.start + 1e-6 && time < item.start + item.duration - 1e-6)
        if (!target) continue
        const newId = command.newClipIds[times.length - 1 - i] ?? `${command.clipId}_s${i}`
        const parts = splitClipAt(target, time, newId, minDur)
        if (!parts) continue
        next.clips = next.clips.flatMap((item) => (item.id === target.id ? parts : [item]))
      }
      return succeed(next, inverse, 'Split clip at detected cuts')
    }
    case 'CreateCompoundClip': {
      if (lockedClipIds(next, command.ids)) return fail('Track is locked')
      const selected = next.clips.filter((clip) => command.ids.includes(clip.id))
      if (selected.length < 2) return fail('Select at least two clips to make a compound clip')
      const host = null
      if (wouldNestInsideSelf(next.sequences ?? [], host, command.sequence.id)) {
        return fail('A sequence cannot contain itself')
      }
      next.clips = next.clips.filter((clip) => !command.ids.includes(clip.id))
      next.clips.push({ ...command.clip, duration: sequenceDuration(command.sequence), kind: 'compound' })
      next.sequences = [...(next.sequences ?? []).filter((item) => item.id !== command.sequence.id), command.sequence]
      return succeed(next, inverse, 'Created compound clip')
    }
    case 'DecomposeCompoundClip': {
      const clip = next.clips.find((item) => item.id === command.clipId)
      if (!clip || clip.kind !== 'compound' || !clip.compoundId) return fail('Select a compound clip to decompose')
      if (clipLocked(next, clip)) return fail('Track is locked')
      const sequence = (next.sequences ?? []).find((item) => item.id === clip.compoundId)
      if (!sequence) return fail('Compound clip contents are missing')
      next.clips = next.clips.filter((item) => item.id !== clip.id)
      for (const inner of sequence.clips) {
        next.clips.push({
          ...inner,
          id: `${clip.id}_${inner.id}`,
          start: clip.start + inner.start - clip.trimIn,
          trackId: clip.trackId,
        })
      }
      next.sequences = pruneUnusedSequences(next.sequences ?? [], next.clips)
      return succeed(next, inverse, 'Decomposed compound clip')
    }
    default:
      return null
  }
}

export function lockedClipIds(state: TimelineState, ids: string[]): boolean {
  return state.clips.some((clip) => ids.includes(clip.id) && clipLocked(state, clip))
}

export type { ClipAttributes }
