import { clipIsAudible } from './audioMix'
import { clampEq, connectCompressor, connectEq, DEFAULT_COMPRESSOR } from './audioEffects'
import { clipPreservePitch, clipSpeed } from './clipSpeed'
import { timeStretchBuffer } from './timeStretch'
import { loadMediaBlob } from './idb'
import { reverseAudioBuffer, reversedBufferOffset } from './reverseAudio'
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
  const assets = new Map(options.assets.map((asset) => [asset.id, asset]))
  const decoded = new Map<string, AudioBuffer | null>()
  const trackBuses = new Map<string, AudioNode>()

  for (const track of options.tracks) {
    const input = offline.createGain()
    const eqed = connectEq(offline, input, clampEq(track.eq))
    const compressed = connectCompressor(offline, eqed, track.compressor ?? DEFAULT_COMPRESSOR)
    compressed.connect(offline.destination)
    trackBuses.set(track.id, input)
  }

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

    const speed = clipSpeed(clip)
    const keepPitch = clipPreservePitch(clip) && Math.abs(speed - 1) > 1e-4
    let sourceBuffer = clip.reversed ? reverseAudioBuffer(offline, buffer) : buffer
    if (keepPitch) sourceBuffer = timeStretchBuffer(offline, sourceBuffer, speed)
    const source = offline.createBufferSource()
    source.buffer = sourceBuffer
    // A stretched buffer already runs at the clip speed, so play it back at rate 1 to keep the pitch.
    source.playbackRate.value = keepPitch ? 1 : speed
    const eqed = connectEq(offline, source, clampEq(clip.eq))
    const compressed = connectCompressor(offline, eqed, clip.compressor ?? DEFAULT_COMPRESSOR)
    const gain = offline.createGain()
    const volume = options.muted ? 0 : options.volume * clip.volume
    gain.gain.value = volume
    compressed.connect(gain)
    gain.connect(trackBuses.get(clip.trackId) ?? offline.destination)

    const localStart = mixStart - clip.start
    const playDuration = mixEnd - mixStart
    const sourceTime = clip.reversed
      ? clip.trimOut - localStart * speed
      : clip.trimIn + localStart * speed
    const sourceOffset = clip.reversed
      ? reversedBufferOffset(sourceBuffer.duration, keepPitch ? sourceTime / speed : sourceTime)
      : (keepPitch ? sourceTime / speed : sourceTime)
    const sourceDuration = keepPitch ? playDuration : playDuration * speed
    source.start(mixStart - startTime, Math.max(0, sourceOffset), sourceDuration)
  }

  return offline.startRendering()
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
