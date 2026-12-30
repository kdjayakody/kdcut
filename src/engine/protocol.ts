import type { ProjectSnapshot, TimelineClip, TimelineMarker, Track } from '../types'
import type { ClipAttributes } from '../lib/clipAttrs'

export const ENGINE_PROTOCOL_VERSION = 1

export interface TimelineState {
  clips: TimelineClip[]
  tracks: Track[]
  markers: TimelineMarker[]
  transitions?: import('../types').TimelineTransition[]
  playhead: number
  frameRate?: number
  inPoint?: number | null
  outPoint?: number | null
  sequences?: import('../types').NestedSequence[]
}

export type EngineCommand =
  | { v: 1; type: 'SplitClip'; clipId: string; playhead: number; newClipId: string }
  | { v: 1; type: 'TrimClip'; clipId: string; edge: 'start' | 'end'; time: number; sourceDuration: number | null }
  | { v: 1; type: 'MoveClip'; clipId: string; start: number; trackId?: string }
  | { v: 1; type: 'MoveClips'; updates: Array<{ id: string; start: number; trackId?: string }> }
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
  | {
      v: 1
      type: 'ReplaceTimeline'
      clips: TimelineClip[]
      markers?: TimelineMarker[]
      playhead?: number
      tracks?: Track[]
      frameRate?: number
      inPoint?: number | null
      outPoint?: number | null
      transitions?: import('../types').TimelineTransition[]
      sequences?: import('../types').NestedSequence[]
    }
  | { v: 1; type: 'AddTrack'; track: Track }
  | { v: 1; type: 'RemoveTrack'; trackId: string }
  | { v: 1; type: 'ReorderTracks'; trackIds: string[] }
  | { v: 1; type: 'UpdateTrack'; trackId: string; patch: Partial<Track> }
  | { v: 1; type: 'RippleDelete'; ids: string[] }
  | { v: 1; type: 'RippleTrim'; clipId: string; edge: 'start' | 'end'; time: number; sourceDuration: number | null }
  | { v: 1; type: 'CloseGap'; trackId: string; time: number }
  | { v: 1; type: 'SetClipTransform'; clipId: string; patch: Partial<TimelineClip> }
  | { v: 1; type: 'ResetClipTransform'; clipId: string }
  | { v: 1; type: 'ReverseClip'; clipId: string; reversed: boolean }
  | { v: 1; type: 'DetachAudio'; clipId: string; audioClip: TimelineClip; linkGroupId?: string }
  | { v: 1; type: 'RestoreAudio'; clipId: string }
  | { v: 1; type: 'LinkClips'; ids: string[]; linkGroupId: string }
  | { v: 1; type: 'UnlinkClips'; ids: string[] }
  | { v: 1; type: 'InsertClip'; clip: TimelineClip; newClipIds?: string[] }
  | { v: 1; type: 'OverwriteClip'; clip: TimelineClip; newClipIds: string[] }
  | { v: 1; type: 'AppendClip'; clip: TimelineClip }
  | { v: 1; type: 'SlipClip'; clipId: string; delta: number; sourceDuration: number | null }
  | { v: 1; type: 'SlideClip'; clipId: string; start: number; sourceDurations: Record<string, number | null> }
  | { v: 1; type: 'RollTrim'; leftClipId: string; rightClipId: string; time: number; sourceDurations: Record<string, number | null> }
  | { v: 1; type: 'PasteAttributes'; ids: string[]; attributes: ClipAttributes }
  | { v: 1; type: 'SetFrameRate'; frameRate: number }
  | { v: 1; type: 'SetInOut'; inPoint: number | null; outPoint: number | null }
  | { v: 1; type: 'ClearInOut' }
  | { v: 1; type: 'NormalizeFrames' }
  | { v: 1; type: 'SetClipKeyframes'; clipId: string; keyframes: import('../types').ClipKeyframes | null }
  | { v: 1; type: 'AddTransition'; transition: import('../types').TimelineTransition }
  | { v: 1; type: 'UpdateTransition'; id: string; patch: Partial<import('../types').TimelineTransition> }
  | { v: 1; type: 'DeleteTransition'; id: string }
  | { v: 1; type: 'SetClipSpeedCurve'; clipId: string; speedCurve: import('../lib/speedRamp').SpeedPoint[] | null }
  | {
      v: 1
      type: 'NumericTrim'
      clipId: string
      tool: 'slip' | 'slide' | 'roll' | 'ripple'
      frames: number
      sourceDuration: number | null
      sourceDurations?: Record<string, number | null>
    }
  | { v: 1; type: 'SplitClipAtTimes'; clipId: string; times: number[]; newClipIds: string[] }
  | {
      v: 1
      type: 'CreateCompoundClip'
      ids: string[]
      sequence: import('../types').NestedSequence
      clip: TimelineClip
    }
  | { v: 1; type: 'DecomposeCompoundClip'; clipId: string }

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
