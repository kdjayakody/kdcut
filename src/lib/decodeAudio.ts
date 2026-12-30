import { loadMediaBlob } from './mediaStore'
import type { MediaAsset } from '../types'

export async function decodeAssetChannels(asset: MediaAsset): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number } | null> {
  const ctx = new AudioContext()
  try {
    const stored = await loadMediaBlob(asset.id)
    const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
    if (!blob) return null
    const buffer = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
    const left = buffer.getChannelData(0).slice()
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : left.slice()
    return { left, right, sampleRate: buffer.sampleRate }
  } catch {
    return null
  } finally {
    await ctx.close().catch(() => undefined)
  }
}

export function mixMono(left: Float32Array, right: Float32Array): Float32Array {
  const out = new Float32Array(left.length)
  for (let i = 0; i < left.length; i += 1) out[i] = 0.5 * (left[i] + (right[i] ?? left[i]))
  return out
}
