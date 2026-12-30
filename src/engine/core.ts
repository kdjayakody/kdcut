import { applyFallbackCommand, queryFallback } from './fallback'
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
}

let wasm: WasmCore | null = null
let loadPromise: Promise<boolean> | null = null
let wasmTrusted = false

function parseResult(raw: string): EngineResult {
  return JSON.parse(raw) as EngineResult
}

function timelinesMatch(left: TimelineState, right: TimelineState): boolean {
  return JSON.stringify(left.clips) === JSON.stringify(right.clips)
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
      },
    ],
    tracks: [],
    markers: [],
    playhead: 2,
  }
  const commands: EngineCommand[] = [
    { v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 2, newClipId: 'clip_2' },
    { v: 1, type: 'TrimClip', clipId: 'clip_1', edge: 'end', time: 3, sourceDuration: 5 },
    { v: 1, type: 'MoveClip', clipId: 'clip_1', start: 1.25 },
    { v: 1, type: 'DeleteClips', ids: ['clip_1'] },
  ]
  return commands.every((command) => {
    const fallback = applyFallbackCommand(state, command)
    const wasmResult = parseResult(core.apply_command(JSON.stringify(state), JSON.stringify(command)))
    if (!fallback.ok || !wasmResult.ok) return fallback.ok === wasmResult.ok
    return timelinesMatch(fallback.timeline, wasmResult.timeline)
  })
}

export function engineUsesWasm(): boolean {
  return wasmTrusted && wasm !== null
}

export async function loadEngineCore(): Promise<boolean> {
  if (wasmTrusted) return true
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    try {
      const modules = import.meta.glob('./pkg/kdcut_core.js')
      const loader = modules['./pkg/kdcut_core.js']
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

export function applyEngineCommand(state: TimelineState, command: EngineCommand): EngineResult {
  if (wasmTrusted && wasm) {
    try {
      const result = parseResult(wasm.apply_command(JSON.stringify(state), JSON.stringify(command)))
      if (typeof result.ok === 'boolean') return result
    } catch {
      wasmTrusted = false
    }
  }
  return applyFallbackCommand(state, command)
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
}
