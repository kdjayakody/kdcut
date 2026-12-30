import { loadMediaBlob } from './mediaStore'
import type { MediaAsset, TimelineClip } from '../types'

const STORAGE_KEY = 'kdcut.audioScrub'
const buffers = new Map<string, AudioBuffer>()
let ctx: AudioContext | null = null
let lastGrain = 0

export function loadAudioScrubEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return true
    return raw !== '0'
  } catch {
    return true
  }
}

export function saveAudioScrubEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Storage may be disabled. Scrubbing still works for this session.
  }
}

export function grainWindow(playhead: number, duration = 0.08): { start: number; duration: number } {
  return { start: Math.max(0, playhead - duration / 2), duration }
}

async function decode(asset: MediaAsset, audio: AudioContext): Promise<AudioBuffer | null> {
  const cached = buffers.get(asset.id)
  if (cached) return cached
  try {
    const stored = await loadMediaBlob(asset.id)
    const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
    if (!blob) return null
    const buffer = await audio.decodeAudioData((await blob.arrayBuffer()).slice(0))
    buffers.set(asset.id, buffer)
    return buffer
  } catch {
    return null
  }
}

export async function playScrubGrain(
  playhead: number,
  clips: TimelineClip[],
  assets: MediaAsset[],
  enabled = loadAudioScrubEnabled(),
): Promise<void> {
  if (!enabled) return
  const now = performance.now()
  if (now - lastGrain < 40) return
  lastGrain = now
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  const window = grainWindow(playhead)
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  for (const clip of clips) {
    if (!clip.assetId || (clip.kind !== 'audio' && clip.kind !== 'video')) continue
    if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
    const asset = assetMap.get(clip.assetId)
    if (!asset || asset.kind === 'image') continue
    const buffer = await decode(asset, ctx)
    if (!buffer) continue
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.value = Math.max(0, clip.volume)
    source.connect(gain)
    gain.connect(ctx.destination)
    const offset = Math.max(0, clip.trimIn + (window.start - clip.start))
    try {
      source.start(0, Math.min(offset, Math.max(0, buffer.duration - 0.01)), window.duration)
    } catch {
      // Ignore grains that cannot start.
    }
  }
}
