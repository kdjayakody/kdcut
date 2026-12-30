import { applyFallbackCommand, queryFallback } from './fallback'
import type { EngineCommand, EngineQuery, EngineResult, TimelineState } from './protocol'
import type { TimelineClip, TimelineMarker, Track } from '../types'

export interface TimelineChangeSet {
  revision: number
  addedClips: TimelineClip[]
  updatedClips: TimelineClip[]
  removedClipIds: string[]
  addedTracks: Track[]
  updatedTracks: Track[]
  removedTrackIds: string[]
  addedMarkers: TimelineMarker[]
  updatedMarkers: TimelineMarker[]
  removedMarkerIds: string[]
  playhead?: number
  frameRate?: number
  inPoint?: number | null
  outPoint?: number | null
}

export interface SessionApplyResult {
  ok: boolean
  revision: number
  changes?: TimelineChangeSet
  timeline?: TimelineState
  error?: string
  message?: string | null
  transferredFullTimeline: boolean
}

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]))
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function diffTimeline(previous: TimelineState, next: TimelineState, revision: number): TimelineChangeSet {
  const prevClips = byId(previous.clips)
  const nextClips = byId(next.clips)
  const prevTracks = byId(previous.tracks)
  const nextTracks = byId(next.tracks)
  const prevMarkers = byId(previous.markers)
  const nextMarkers = byId(next.markers)
  return {
    revision,
    addedClips: next.clips.filter((clip) => !prevClips.has(clip.id)),
    updatedClips: next.clips.filter((clip) => prevClips.has(clip.id) && !same(prevClips.get(clip.id), clip)),
    removedClipIds: previous.clips.filter((clip) => !nextClips.has(clip.id)).map((clip) => clip.id),
    addedTracks: next.tracks.filter((track) => !prevTracks.has(track.id)),
    updatedTracks: next.tracks.filter((track) => prevTracks.has(track.id) && !same(prevTracks.get(track.id), track)),
    removedTrackIds: previous.tracks.filter((track) => !nextTracks.has(track.id)).map((track) => track.id),
    addedMarkers: next.markers.filter((marker) => !prevMarkers.has(marker.id)),
    updatedMarkers: next.markers.filter((marker) => prevMarkers.has(marker.id) && !same(prevMarkers.get(marker.id), marker)),
    removedMarkerIds: previous.markers.filter((marker) => !nextMarkers.has(marker.id)).map((marker) => marker.id),
    playhead: previous.playhead !== next.playhead ? next.playhead : undefined,
    frameRate: previous.frameRate !== next.frameRate ? next.frameRate : undefined,
    inPoint: previous.inPoint !== next.inPoint ? next.inPoint ?? null : undefined,
    outPoint: previous.outPoint !== next.outPoint ? next.outPoint ?? null : undefined,
  }
}

export function applyChangeSet(state: TimelineState, changes: TimelineChangeSet): TimelineState {
  const updatedClips = new Map(changes.updatedClips.map((clip) => [clip.id, clip]))
  const clips = state.clips
    .filter((clip) => !changes.removedClipIds.includes(clip.id))
    .map((clip) => updatedClips.get(clip.id) ?? clip)
    .concat(changes.addedClips)
  const updatedTracks = new Map(changes.updatedTracks.map((track) => [track.id, track]))
  const tracks = state.tracks
    .filter((track) => !changes.removedTrackIds.includes(track.id))
    .map((track) => updatedTracks.get(track.id) ?? track)
    .concat(changes.addedTracks)
  const updatedMarkers = new Map(changes.updatedMarkers.map((marker) => [marker.id, marker]))
  const markers = state.markers
    .filter((marker) => !changes.removedMarkerIds.includes(marker.id))
    .map((marker) => updatedMarkers.get(marker.id) ?? marker)
    .concat(changes.addedMarkers)
  return {
    ...state,
    clips,
    tracks,
    markers,
    playhead: changes.playhead ?? state.playhead,
    frameRate: changes.frameRate ?? state.frameRate,
    inPoint: changes.inPoint === undefined ? state.inPoint : changes.inPoint,
    outPoint: changes.outPoint === undefined ? state.outPoint : changes.outPoint,
  }
}

export class FallbackEngineSession {
  private timeline: TimelineState
  private revision = 0
  private undo: TimelineState[] = []

  constructor(timeline: TimelineState) {
    this.timeline = structuredClone(timeline)
  }

  snapshot(): TimelineState {
    return structuredClone(this.timeline)
  }

  currentRevision(): number {
    return this.revision
  }

  apply(command: EngineCommand): SessionApplyResult {
    const previous = this.timeline
    const result = applyFallbackCommand(previous, command)
    if (!result.ok) {
      return { ok: false, revision: this.revision, error: result.error, transferredFullTimeline: false }
    }
    this.undo.push(previous)
    this.timeline = result.timeline
    this.revision += 1
    return {
      ok: true,
      revision: this.revision,
      changes: diffTimeline(previous, result.timeline, this.revision),
      message: result.message,
      transferredFullTimeline: false,
    }
  }

  applyBatch(commands: EngineCommand[]): SessionApplyResult {
    const start = structuredClone(this.timeline)
    const startRevision = this.revision
    const startUndo = this.undo.length
    for (const command of commands) {
      const result = this.apply(command)
      if (!result.ok) {
        this.timeline = start
        this.revision = startRevision
        this.undo.length = startUndo
        return { ok: false, revision: this.revision, error: result.error, transferredFullTimeline: false }
      }
    }
    return {
      ok: true,
      revision: this.revision,
      changes: diffTimeline(start, this.timeline, this.revision),
      message: 'Batch applied',
      transferredFullTimeline: false,
    }
  }

  query(query: EngineQuery) {
    return queryFallback(this.timeline, query)
  }
}

export function sessionResultToEngineResult(session: FallbackEngineSession, result: SessionApplyResult): EngineResult {
  if (!result.ok) return { ok: false, v: 1, error: result.error ?? 'Engine session failed' }
  return {
    ok: true,
    v: 1,
    timeline: session.snapshot(),
    inverse: { v: 1, type: 'ReplaceTimeline', clips: session.snapshot().clips },
    message: result.message ?? null,
  }
}
