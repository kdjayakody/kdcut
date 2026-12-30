import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyFallbackCommand, queryFallback } from './fallback'
import type { EngineCommand, EngineQuery, TimelineState } from './protocol'

const pkgDir = resolve(import.meta.dirname, 'pkg')
const wasmPath = resolve(pkgDir, 'kdcut_core_bg.wasm')
const jsPath = resolve(pkgDir, 'kdcut_core.js')

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      const item = (value as Record<string, unknown>)[key]
      if (item !== undefined) out[key] = canonical(item)
    }
    return out
  }
  return value
}

const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

const kinds = ['video', 'audio', 'image', 'text', 'generated'] as const
const tracks = ['track_video', 'track_audio', 'track_text']

describe('wasm differential parity', () => {
  it.skipIf(!existsSync(wasmPath) || !existsSync(jsPath))(
    'matches the TypeScript fallback across random states and every command',
    async () => {
      const core = await import(/* @vite-ignore */ jsPath)
      await core.default({ module_or_path: readFileSync(wasmPath) })
      const rnd = seeded(20261230)
      const pick = <T,>(items: readonly T[]) => items[Math.floor(rnd() * items.length)]
      const r3 = (x: number) => Math.round(x * 1000) / 1000

      const clip = (i: number) => {
        const kind = pick(kinds)
        const start = r3(rnd() * 8)
        const duration = r3(0.1 + rnd() * 6)
        const trimIn = kind === 'video' || kind === 'audio' ? r3(rnd() * 2) : 0
        const c: Record<string, unknown> = {
          id: 'c' + i,
          trackId: pick(tracks),
          kind,
          name: 'n' + i,
          start,
          duration,
          trimIn,
          trimOut: r3(trimIn + duration),
          volume: r3(rnd()),
          opacity: r3(rnd()),
        }
        if (kind !== 'text' && kind !== 'generated') c.assetId = 'a' + i
        if (rnd() < 0.5) c.fadeIn = r3(rnd() * duration)
        if (rnd() < 0.5) c.fadeOut = r3(rnd() * duration)
        if (rnd() < 0.3) c.fadeInRange = [r3(rnd()), r3(rnd())]
        if (rnd() < 0.3) c.fadeOutRange = [r3(rnd()), r3(rnd())]
        if (kind === 'text') Object.assign(c, { text: 'Hello ' + i, fontSize: 20 + Math.floor(rnd() * 60), color: '#ffffff', x: r3(rnd()), y: r3(rnd()) })
        if (rnd() < 0.3) c.labelColor = '#ff0000'
        return c
      }

      const mismatches: string[] = []
      for (let i = 0; i < 3000; i++) {
        const n = 1 + Math.floor(rnd() * 5)
        const clips = Array.from({ length: n }, (_, k) => clip(k))
        const markers = Array.from({ length: Math.floor(rnd() * 3) }, (_, k) => ({ id: 'm' + k, time: r3(rnd() * 10), label: 'M' + k, color: '#fff' }))
        const state = { clips, tracks: [], markers, playhead: r3(rnd() * 10) } as unknown as TimelineState
        const ids = clips.map((c) => c.id as string)
        const id = pick(ids)
        const target = clips.find((c) => c.id === id)!
        const t = () => r3(rnd() * 12 - 1)
        const src = () => pick([null, r3(1 + rnd() * 8), target.trimOut as number])
        const commands: EngineCommand[] = [
          { v: 1, type: 'SplitClip', clipId: id, playhead: r3((target.start as number) + rnd() * (target.duration as number)), newClipId: 'new' + i },
          { v: 1, type: 'TrimClip', clipId: id, edge: pick(['start', 'end'] as const), time: t(), sourceDuration: src() },
          { v: 1, type: 'MoveClip', clipId: id, start: t() },
          { v: 1, type: 'MoveClips', updates: ids.filter(() => rnd() < 0.6).map((x) => ({ id: x, start: t() })) },
          { v: 1, type: 'DeleteClips', ids: ids.filter(() => rnd() < 0.5) },
          { v: 1, type: 'AddClip', clip: clip(99) as never },
          {
            v: 1,
            type: 'UpdateClip',
            clipId: id,
            patch: Object.fromEntries(
              ['start', 'duration', 'trimIn', 'trimOut', 'volume', 'opacity', 'fadeIn', 'fadeOut', 'fontSize', 'x', 'y']
                .filter(() => rnd() < 0.25)
                .map((k) => [k, t()]),
            ),
            sourceDuration: src(),
          },
          { v: 1, type: 'SetClipFade', clipId: id, edge: pick(['in', 'out'] as const), seconds: t() },
          { v: 1, type: 'SetClipLabelColor', ids: ids.filter(() => rnd() < 0.6), color: pick([null, '#123456', '#ff0000']) },
          { v: 1, type: 'AddMarker', marker: { id: 'mx' + i, time: r3(rnd() * 10), label: 'X', color: '#fff' } },
          { v: 1, type: 'UpdateMarker', id: markers.length ? pick(markers).id : 'none', patch: { time: t(), label: 'L' } },
          { v: 1, type: 'DeleteMarker', id: markers.length ? pick(markers).id : 'none' },
          { v: 1, type: 'SetPlayhead', time: t() },
          { v: 1, type: 'PasteClips', clips: [clip(50), clip(51)] as never },
          { v: 1, type: 'DuplicateClips', clips: [clip(60)] as never },
          { v: 1, type: 'AddTrack', track: { id: 'tv2', kind: 'video', name: 'V2' } },
          { v: 1, type: 'RippleDelete', ids: [id] },
          { v: 1, type: 'RippleDeleteRange', start: r3(rnd() * 3), end: r3(3 + rnd() * 3) },
          { v: 1, type: 'SlipClip', clipId: id, delta: t(), sourceDuration: src() },
          { v: 1, type: 'ReverseClip', clipId: id, reversed: rnd() < 0.5 },
          { v: 1, type: 'SetFrameRate', frameRate: pick([24, 25, 30, 60]) },
          { v: 1, type: 'SetInOut', inPoint: r3(rnd() * 3), outPoint: r3(4 + rnd() * 3) },
          { v: 1, type: 'LinkClips', ids, linkGroupId: 'lg' },
          { v: 1, type: 'PasteAttributes', ids: [id], attributes: { opacity: r3(rnd()), fadeIn: r3(rnd()) } },
          {
            v: 1,
            type: 'InsertClip',
            clip: { ...(clip(80) as object), id: 'ins' + i, start: t(), duration: r3(0.2 + rnd() * 2) } as never,
            newClipIds: ['insplit' + i],
          },
        ]
        for (const command of commands) {
          const fallback = applyFallbackCommand(state, command)
          const wasm = JSON.parse(core.apply_command(JSON.stringify(state), JSON.stringify(command)))
          const ok = fallback.ok === wasm.ok && (!fallback.ok || (same(fallback.timeline, wasm.timeline) && same(fallback.inverse, wasm.inverse)))
          if (!ok && mismatches.length < 5) mismatches.push(JSON.stringify({ state, command, fallback, wasm }))
        }
        const queries: EngineQuery[] = [
          { v: 1, type: 'Duration' },
          { v: 1, type: 'TimelineSnapshot' },
          { v: 1, type: 'ClipAtTime', time: r3(rnd() * 10) },
          { v: 1, type: 'EvaluateClipAnimation', clipId: id, time: r3(rnd() * 10) },
        ]
        for (const query of queries) {
          const fallback = queryFallback(state, query)
          const wasm = JSON.parse(core.query(JSON.stringify(state), JSON.stringify(query)))
          if (!same(fallback, wasm) && mismatches.length < 5) mismatches.push(JSON.stringify({ state, query, fallback, wasm }))
        }
      }
      expect(mismatches).toEqual([])
    },
    60000,
  )
})
