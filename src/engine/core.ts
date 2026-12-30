import { applyFallbackCommand, queryFallback } from './fallback'
import { applyChangeSet, FallbackEngineSession, type TimelineChangeSet } from './session'
import { detectWasmSimd } from '../lib/simdAudio'
import {
  ENGINE_PROTOCOL_VERSION,
  type EngineCommand,
  type EngineQuery,
  type EngineResult,
  type TimelineState,
} from './protocol'

interface WasmCore {
  default: (moduleOrPath?: unknown) => Promise<unknown>
  version: () => string
  protocol_version: () => number
  apply_command: (stateJson: string, commandJson: string) => string
  query: (stateJson: string, queryJson: string) => string
  parse_snapshot: (json: string) => string
  WasmEngineSession?: new (stateJson: string) => {
    apply: (commandJson: string) => string
    apply_batch: (commandsJson: string) => string
    snapshot: () => string
    query: (queryJson: string) => string
    revision: () => number
  }
}

let wasm: WasmCore | null = null
let loadPromise: Promise<boolean> | null = null
let wasmTrusted = false
let fallbackSession: FallbackEngineSession | null = null
let wasmSession: InstanceType<NonNullable<WasmCore['WasmEngineSession']>> | null = null
let sessionSnapshot: TimelineState | null = null

function parseResult(raw: string): EngineResult {
  return JSON.parse(raw) as EngineResult
}

// Compare values regardless of key order: the Rust engine serializes clip
// fields in a different order than the TypeScript objects use.
function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (typeof left !== typeof right || left === null || right === null) return false
  if (typeof left !== 'object') return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => deepEqual(item, right[index]))
  }
  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((key) => a[key] !== undefined || b[key] !== undefined))
  for (const key of keys) {
    if (a[key] === undefined && b[key] === undefined) continue
    if (a[key] === undefined || b[key] === undefined) return false
    if (!deepEqual(a[key], b[key])) return false
  }
  return true
}

function timelinesMatch(left: TimelineState, right: TimelineState): boolean {
  return (
    deepEqual(left.clips, right.clips) &&
    deepEqual(left.tracks, right.tracks) &&
    deepEqual(left.markers, right.markers) &&
    deepEqual(left.transitions ?? [], right.transitions ?? []) &&
    deepEqual(left.playhead, right.playhead) &&
    deepEqual(left.frameRate, right.frameRate) &&
    deepEqual(left.inPoint, right.inPoint) &&
    deepEqual(left.outPoint, right.outPoint)
  )
}

function verifyParity(core: WasmCore): boolean {
  if (core.protocol_version() !== ENGINE_PROTOCOL_VERSION) return false
  const state: TimelineState = {
    clips: [
      {
        id: 'clip_1',
        trackId: 'track_video',
        assetId: 'asset_v1',
        kind: 'video',
        name: 'clip.mp4',
        start: 0,
        duration: 5,
        trimIn: 0,
        trimOut: 5,
        volume: 1,
        opacity: 1,
        fadeIn: 1,
        fadeOut: 0.5,
      },
      {
        id: 'clip_text',
        trackId: 'track_text',
        kind: 'text',
        name: 'Title',
        start: 0.5,
        duration: 3,
        trimIn: 0,
        trimOut: 3,
        volume: 1,
        opacity: 0.8,
        text: 'Title',
        fontSize: 48,
        color: '#ffffff',
        x: 0.5,
        y: 0.8,
        labelColor: '#ff0000',
      },
      {
        id: 'clip_audio',
        trackId: 'track_audio',
        assetId: 'asset_a1',
        kind: 'audio',
        name: 'tone.wav',
        start: 1,
        duration: 6,
        trimIn: 0.5,
        trimOut: 6.5,
        volume: 0.7,
        opacity: 1,
      },
    ],
    tracks: [
      { id: 'track_video', kind: 'video', name: 'V1  Video / Image' },
      { id: 'track_text', kind: 'text', name: 'T1  Text Overlay' },
      { id: 'track_audio', kind: 'audio', name: 'A1  Audio' },
    ],
    markers: [
      { id: 'marker_1', time: 1.5, label: 'Marker 1', color: '#facc15' },
      { id: 'marker_2', time: 6.5, label: 'Marker 2', color: '#facc15' },
    ],
    playhead: 2,
  }
  const pasted = { ...state.clips[0], id: 'clip_pasted', start: 8 }
  const commands: EngineCommand[] = [
    { v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 2, newClipId: 'clip_2' },
    { v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 0.05, newClipId: 'clip_2' },
    { v: 1, type: 'TrimClip', clipId: 'clip_1', edge: 'end', time: 3, sourceDuration: 5 },
    { v: 1, type: 'TrimClip', clipId: 'clip_1', edge: 'start', time: 0.75, sourceDuration: 5 },
    { v: 1, type: 'TrimClip', clipId: 'clip_audio', edge: 'start', time: 0, sourceDuration: 7 },
    { v: 1, type: 'MoveClip', clipId: 'clip_1', start: 1.25 },
    { v: 1, type: 'MoveClips', updates: [{ id: 'clip_1', start: 2.333 }, { id: 'clip_text', start: -1 }] },
    { v: 1, type: 'DeleteClips', ids: ['clip_1', 'clip_audio'] },
    { v: 1, type: 'AddClip', clip: pasted },
    { v: 1, type: 'UpdateClip', clipId: 'clip_text', patch: { fontSize: 400, x: -1, text: 'New' }, sourceDuration: null },
    { v: 1, type: 'UpdateClip', clipId: 'clip_1', patch: { trimIn: 4.95 }, sourceDuration: 5 },
    { v: 1, type: 'UpdateClip', clipId: 'clip_1', patch: { duration: 0.01 }, sourceDuration: 5 },
    { v: 1, type: 'UpdateClip', clipId: 'clip_1', patch: { fadeIn: 10 }, sourceDuration: 5 },
    { v: 1, type: 'UpdateClip', clipId: 'clip_audio', patch: { volume: 3, fadeIn: 1 }, sourceDuration: 7 },
    { v: 1, type: 'SetClipFade', clipId: 'clip_1', edge: 'in', seconds: 4.8 },
    { v: 1, type: 'SetClipFade', clipId: 'clip_1', edge: 'out', seconds: 2 },
    { v: 1, type: 'SetClipLabelColor', ids: ['clip_1', 'clip_text'], color: '#00ff00' },
    { v: 1, type: 'SetClipLabelColor', ids: ['clip_text'], color: null },
    { v: 1, type: 'AddMarker', marker: { id: 'marker_3', time: 0.25, label: 'Marker 3', color: '#facc15' } },
    { v: 1, type: 'UpdateMarker', id: 'marker_1', patch: { time: 7.123456, label: 'Renamed' } },
    { v: 1, type: 'DeleteMarker', id: 'marker_2' },
    { v: 1, type: 'SetPlayhead', time: 99 },
    { v: 1, type: 'PasteClips', clips: [pasted] },
    { v: 1, type: 'DuplicateClips', clips: [{ ...pasted, id: 'clip_dup' }] },
    { v: 1, type: 'AddTrack', track: { id: 'track_video_2', kind: 'video', name: 'V2  Video / Image' } },
    { v: 1, type: 'RippleDelete', ids: ['clip_1'] },
    { v: 1, type: 'SetFrameRate', frameRate: 24 },
    { v: 1, type: 'SetInOut', inPoint: 0.5, outPoint: 2 },
    { v: 1, type: 'ReverseClip', clipId: 'clip_1', reversed: true },
    { v: 1, type: 'LinkClips', ids: ['clip_1', 'clip_audio'], linkGroupId: 'link_1' },
    { v: 1, type: 'SlipClip', clipId: 'clip_1', delta: 0.25, sourceDuration: 5 },
    { v: 1, type: 'PasteAttributes', ids: ['clip_text'], attributes: { opacity: 0.5, fadeIn: 0.2 } },
    {
      v: 1,
      type: 'InsertClip',
      clip: { ...state.clips[0], id: 'clip_insert', start: 2, duration: 1, trimIn: 0, trimOut: 1 },
      newClipIds: ['clip_insert_split'],
    },
  ]
  const commandsMatch = commands.every((command) => {
    const fallback = applyFallbackCommand(state, command)
    const wasmResult = parseResult(core.apply_command(JSON.stringify(state), JSON.stringify(command)))
    if (!fallback.ok || !wasmResult.ok) {
      return fallback.ok === wasmResult.ok && (fallback.ok || fallback.error === (wasmResult as { error?: string }).error)
    }
    return (
      timelinesMatch(fallback.timeline, wasmResult.timeline) &&
      (fallback.message ?? null) === (wasmResult.message ?? null)
    )
  })
  if (!commandsMatch) return false
  const queries: EngineQuery[] = [
    { v: 1, type: 'Duration' },
    { v: 1, type: 'TimelineSnapshot' },
    { v: 1, type: 'ClipAtTime', time: 2 },
    { v: 1, type: 'ClipAtTime', time: 1.2, trackId: 'track_audio' },
  ]
  return queries.every((item) =>
    deepEqual(queryFallback(state, item), JSON.parse(core.query(JSON.stringify(state), JSON.stringify(item)))),
  )
}

export function engineUsesWasm(): boolean {
  return wasmTrusted && wasm !== null
}

export async function loadEngineCore(): Promise<boolean> {
  if (wasmTrusted) return true
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    try {
      const simdModules = import.meta.glob('./pkg-simd/kdcut_core_simd.js')
      const baselineModules = import.meta.glob('./pkg/kdcut_core.js')
      const simdLoader = simdModules['./pkg-simd/kdcut_core_simd.js']
      const baselineLoader = baselineModules['./pkg/kdcut_core.js']
      const loader = detectWasmSimd() && typeof simdLoader === 'function' ? simdLoader : baselineLoader
      if (!loader) return false
      const core = (await loader()) as WasmCore
      await core.default()
      if (!verifyParity(core)) {
        wasm = null
        wasmTrusted = false
        return false
      }
      wasm = core
      wasmTrusted = true
      return true
    } catch {
      wasm = null
      wasmTrusted = false
      return false
    }
  })()
  return loadPromise
}

function sameTimeline(left: TimelineState, right: TimelineState): boolean {
  return timelinesMatch(left, right)
}

function ensureSessions(state: TimelineState): void {
  if (!sessionSnapshot || !sameTimeline(sessionSnapshot, state)) {
    fallbackSession = new FallbackEngineSession(state)
    sessionSnapshot = state
    if (wasmTrusted && wasm?.WasmEngineSession) {
      try {
        wasmSession = new wasm.WasmEngineSession(JSON.stringify(state))
      } catch {
        wasmSession = null
      }
    }
  }
}

export function applyEngineCommand(state: TimelineState, command: EngineCommand): EngineResult {
  const fallback = applyFallbackCommand(state, command)
  ensureSessions(state)
  if (wasmTrusted && wasmSession) {
    try {
      const raw = JSON.parse(wasmSession.apply(JSON.stringify(command))) as {
        ok: boolean
        error?: string
        changes?: TimelineChangeSet
      }
      if (raw.ok && raw.changes && fallback.ok) {
        const next = applyChangeSet(state, raw.changes)
        if (timelinesMatch(next, fallback.timeline)) {
          sessionSnapshot = next
          fallbackSession = new FallbackEngineSession(next)
          return { ...fallback, timeline: next }
        }
      }
    } catch {
      wasmTrusted = false
      wasmSession = null
    }
  } else if (fallback.ok) {
    const sessionResult = fallbackSession?.apply(command)
    if (sessionResult?.ok && sessionResult.changes) {
      const next = applyChangeSet(state, sessionResult.changes)
      if (timelinesMatch(next, fallback.timeline)) {
        sessionSnapshot = next
        return { ...fallback, timeline: next }
      }
    }
  }
  if (fallback.ok) {
    sessionSnapshot = fallback.timeline
    fallbackSession = new FallbackEngineSession(fallback.timeline)
  }
  return fallback
}

export function queryEngine(state: TimelineState, query: EngineQuery) {
  if (wasmTrusted && wasm) {
    try {
      return JSON.parse(wasm.query(JSON.stringify(state), JSON.stringify(query))) as ReturnType<
        typeof queryFallback
      >
    } catch {
      wasmTrusted = false
    }
  }
  return queryFallback(state, query)
}

export function resetEngineCoreForTests() {
  wasm = null
  wasmTrusted = false
  loadPromise = null
  fallbackSession = null
  wasmSession = null
  sessionSnapshot = null
}
