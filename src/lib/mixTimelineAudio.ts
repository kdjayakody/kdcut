import { clipIsAudible } from './audioMix'
import { clipSpeed } from './clipSpeed'
import { loadMediaBlob } from './idb'
import type { MediaAsset, TimelineClip, Track } from '../types'

const SAMPLE_RATE = 48000

async function decodeAsset(asset: MediaAsset, ctx: BaseAudioContext): Promise<AudioBuffer | null> {
  try {
    const stored = await loadMediaBlob(asset.id)
    const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
    if (!blob) return null
    return await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
  } catch {
    return null
  }
}

function fadeGain(clip: TimelineClip, localTime: number): number {
  const fadeIn = clip.fadeIn ?? 0
  const fadeOut = clip.fadeOut ?? 0
  let gain = 1
  if (fadeIn > 0 && localTime < fadeIn) gain *= localTime / fadeIn
  if (fadeOut > 0 && localTime > clip.duration - fadeOut) {
    gain *= Math.max(0, (clip.duration - localTime) / fadeOut)
  }
  return gain
}

export async function mixTimelineAudio(options: {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  duration: number
  startTime?: number
  volume: number
  muted: boolean
}): Promise<AudioBuffer> {
  const startTime = Math.max(0, options.startTime ?? 0)
  const duration = Math.max(0.1, options.duration)
  const frames = Math.max(1, Math.round(duration * SAMPLE_RATE))
  const offline = new OfflineAudioContext(2, frames, SAMPLE_RATE)
  const output = offline.createBuffer(2, frames, SAMPLE_RATE)
  const left = output.getChannelData(0)
  const right = output.getChannelData(1)
  const assets = new Map(options.assets.map((asset) => [asset.id, asset]))
  const decoded = new Map<string, AudioBuffer | null>()

  for (const clip of options.clips) {
    if (!clip.assetId) continue
    if (clip.kind !== 'audio' && clip.kind !== 'video') continue
    if (options.tracks.length > 0 && !clipIsAudible(clip, options.tracks)) continue
    const asset = assets.get(clip.assetId)
    if (!asset || asset.kind === 'image') continue
    if (!decoded.has(asset.id)) decoded.set(asset.id, await decodeAsset(asset, offline))
    const buffer = decoded.get(asset.id)
    if (!buffer) continue

    const clipStart = clip.start
    const clipEnd = clip.start + clip.duration
    const mixStart = Math.max(startTime, clipStart)
    const mixEnd = Math.min(startTime + duration, clipEnd)
    if (mixEnd <= mixStart) continue

    const srcL = buffer.getChannelData(0)
    const srcR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : srcL
    const volume = options.muted ? 0 : options.volume * clip.volume

    for (let t = mixStart; t < mixEnd; t += 1 / SAMPLE_RATE) {
      const local = t - clip.start
      const speed = clipSpeed(clip)
      const sourceTime = clip.reversed ? clip.trimOut - local * speed : clip.trimIn + local * speed
      const srcIndex = Math.floor(sourceTime * buffer.sampleRate)
      if (srcIndex < 0 || srcIndex >= buffer.length) continue
      const destIndex = Math.floor((t - startTime) * SAMPLE_RATE)
      if (destIndex < 0 || destIndex >= frames) continue
      const gain = volume * fadeGain(clip, local)
      left[destIndex] += (srcL[srcIndex] ?? 0) * gain
      right[destIndex] += (srcR[srcIndex] ?? 0) * gain
    }
  }

  for (let i = 0; i < frames; i += 1) {
    left[i] = Math.max(-1, Math.min(1, left[i]))
    right[i] = Math.max(-1, Math.min(1, right[i]))
  }
  return output
}

export function pickAudioRecorderMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/mpeg',
  ]
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

export function extensionForAudioMime(mimeType: string): string {
  if (mimeType.includes('mp4') || mimeType.includes('m4a') || mimeType.includes('aac')) return 'm4a'
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3'
  if (mimeType.includes('ogg') || mimeType.includes('opus')) return 'opus'
  if (mimeType.includes('webm')) return 'webm'
  return 'wav'
}
