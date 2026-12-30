import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyFallbackCommand } from './fallback'
import type { EngineCommand, TimelineState } from './protocol'

const pkgDir = resolve(import.meta.dirname, 'pkg')
const wasmPath = resolve(pkgDir, 'kdcut_core_bg.wasm')
const jsPath = resolve(pkgDir, 'kdcut_core.js')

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

describe('split frame snapping', () => {
  it('snaps a blade split onto the project frame in the TypeScript fallback', () => {
    const framed: TimelineState = {
      ...state,
      frameRate: 30,
      clips: [{ ...state.clips[0], duration: 12, trimOut: 12 }],
    }
    const result = applyFallbackCommand(framed, {
      v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 10.89, newClipId: 'clip_2',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.timeline.clips[1].start).toBeCloseTo(Math.round(10.89 * 30) / 30, 8)
      expect(result.timeline.clips[0].start + result.timeline.clips[0].duration).toBeCloseTo(result.timeline.clips[1].start, 8)
    }
  })
})

describe('wasm parity', () => {
  it.skipIf(!existsSync(wasmPath) || !existsSync(jsPath))(
    'matches the TypeScript fallback for split, trim, move and delete',
    async () => {
      const core = await import(/* @vite-ignore */ jsPath)
      await core.default({ module_or_path: readFileSync(wasmPath) })
      expect(core.protocol_version()).toBe(1)
      for (const command of commands) {
        const fallback = applyFallbackCommand(state, command)
        const wasm = JSON.parse(core.apply_command(JSON.stringify(state), JSON.stringify(command)))
        expect(wasm.ok).toBe(fallback.ok)
        if (fallback.ok && wasm.ok) {
          expect(wasm.timeline.clips).toEqual(fallback.timeline.clips)
        }
      }
    },
  )

  it.skipIf(!existsSync(wasmPath) || !existsSync(jsPath))(
    'snaps an off-frame split to the project frame in both engines',
    async () => {
      const core = await import(/* @vite-ignore */ jsPath)
      await core.default({ module_or_path: readFileSync(wasmPath) })
      const framed: TimelineState = {
        ...state,
        frameRate: 30,
        clips: [{ ...state.clips[0], duration: 12, trimOut: 12 }],
      }
      const command: EngineCommand = { v: 1, type: 'SplitClip', clipId: 'clip_1', playhead: 10.89, newClipId: 'clip_2' }
      const fallback = applyFallbackCommand(framed, command)
      const wasm = JSON.parse(core.apply_command(JSON.stringify(framed), JSON.stringify(command)))
      expect(fallback.ok).toBe(true)
      expect(wasm.ok).toBe(true)
      if (fallback.ok && wasm.ok) {
        expect(fallback.timeline.clips[1].start).toBeCloseTo(Math.round(10.89 * 30) / 30, 8)
        expect(wasm.timeline.clips).toEqual(fallback.timeline.clips)
      }
    },
  )
})

describe('engine loading', () => {
  it.skipIf(!existsSync(wasmPath) || !existsSync(jsPath))(
    'trusts the WebAssembly engine after the load-time parity check',
    async () => {
      const { loadEngineCore, engineUsesWasm, resetEngineCoreForTests } = await import('./core')
      resetEngineCoreForTests()
      expect(await loadEngineCore()).toBe(true)
      expect(engineUsesWasm()).toBe(true)
      resetEngineCoreForTests()
    },
  )
})
