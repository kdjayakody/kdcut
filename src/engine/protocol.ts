import type { ProjectSnapshot, TimelineClip, TimelineMarker, Track } from '../types'

export const ENGINE_PROTOCOL_VERSION = 1

export interface TimelineState {
  clips: TimelineClip[]
  tracks: Track[]
  markers: TimelineMarker[]
  playhead: number
}

export type EngineCommand =
  | { v: 1; type: 'SplitClip'; clipId: string; playhead: number; newClipId: string }
  | { v: 1; type: 'TrimClip'; clipId: string; edge: 'start' | 'end'; time: number; sourceDuration: number | null }
  | { v: 1; type: 'MoveClip'; clipId: string; start: number }
  | { v: 1; type: 'MoveClips'; updates: Array<{ id: string; start: number }> }
  | { v: 1; type: 'DeleteClips'; ids: string[] }
  | { v: 1; type: 'AddClip'; clip: TimelineClip }
  | { v: 1; type: 'UpdateClip'; clipId: string; patch: Partial<TimelineClip>; sourceDuration: number | null }
  | { v: 1; type: 'SetClipFade'; clipId: string; edge: 'in' | 'out'; seconds: number }
  | { v: 1; type: 'SetClipLabelColor'; ids: string[]; color: string | null }
  | { v: 1; type: 'AddMarker'; marker: TimelineMarker }
  | { v: 1; type: 'UpdateMarker'; id: string; patch: Partial<TimelineMarker> }
  | { v: 1; type: 'DeleteMarker'; id: string }
  | { v: 1; type: 'SetPlayhead'; time: number }
  | { v: 1; type: 'PasteClips'; clips: TimelineClip[] }
  | { v: 1; type: 'DuplicateClips'; clips: TimelineClip[] }
  | { v: 1; type: 'ReplaceTimeline'; clips: TimelineClip[]; markers?: TimelineMarker[]; playhead?: number }

export type EngineQuery =
  | { v: 1; type: 'TimelineSnapshot' }
  | { v: 1; type: 'Duration' }
  | { v: 1; type: 'ClipAtTime'; time: number; trackId?: string }

export interface EngineSuccess {
  ok: true
  v: 1
  timeline: TimelineState
  inverse: EngineCommand
  message: string | null
}

export interface EngineFailure {
  ok: false
  v: 1
  error: string
}

export type EngineResult = EngineSuccess | EngineFailure

export interface DurationQueryResult {
  ok: true
  v: 1
  duration: number
  seekLimit: number
}

export interface ClipAtTimeResult {
  ok: true
  v: 1
  clip: TimelineClip | null
}

export function command(body: Omit<EngineCommand, 'v'> | EngineCommand): EngineCommand {
  return { ...body, v: ENGINE_PROTOCOL_VERSION } as EngineCommand
}

export function query(body: Omit<EngineQuery, 'v'> | EngineQuery): EngineQuery {
  return { ...body, v: ENGINE_PROTOCOL_VERSION } as EngineQuery
}

export function isProtocolVersion(value: unknown): value is 1 {
  return value === ENGINE_PROTOCOL_VERSION
}

export type SnapshotParseResult =
  | { ok: true; v: 1; snapshot: ProjectSnapshot }
  | EngineFailure
