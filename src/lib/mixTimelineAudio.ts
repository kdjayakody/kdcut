import { clipIsAudible } from './audioMix'
import { clampEq, connectCompressor, connectEq, DEFAULT_COMPRESSOR } from './audioEffects'
import { clipPreservePitch, clipSpeed } from './clipSpeed'
import { hasSpeedRamp } from './speedRamp'
import { sourceTimeForClip } from './transform'
import { flattenTimeline } from './compound'
import type { NestedSequence } from '../types'
import { timeStretchBuffer } from './timeStretch'
import { loadMediaBlob } from './idb'
import { reverseAudioBuffer, reversedBufferOffset } from './reverseAudio'
import { processVoiceChannels, reduceNoiseChannel, voiceActive, clampVoice } from './audioDsp'
import { applyGain, loudnessGain, measureLufs } from './loudness'
import { duckingGain, panGains, trackGain, trackPan, transitionGainForClip } from './audioMixGraph'
import { evaluateClipProp } from './keyframes'
import type { MediaAsset, TimelineClip, TimelineTransition, Track } from '../types'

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

export function processClipBuffer(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  clip: TimelineClip,
): AudioBuffer {
  const channels = Math.max(1, buffer.numberOfChannels)
  const left = buffer.getChannelData(0)
  const right = channels > 1 ? buffer.getChannelData(1) : left
  let nextLeft: Float32Array = new Float32Array(left)
  let nextRight: Float32Array = new Float32Array(right)
  if (voiceActive(clip.voice)) {
    const processed = processVoiceChannels(nextLeft, nextRight, clampVoice(clip.voice), buffer.sampleRate)
    nextLeft = new Float32Array(processed.left)
    nextRight = new Float32Array(processed.right)
  }
  if ((clip.audioDenoise ?? 0) > 0.01) {
    nextLeft = new Float32Array(reduceNoiseChannel(nextLeft, clip.audioDenoise ?? 0, buffer.sampleRate))
    nextRight = new Float32Array(reduceNoiseChannel(nextRight, clip.audioDenoise ?? 0, buffer.sampleRate))
  }
  if (Number.isFinite(clip.normalizeGain) && clip.normalizeGain !== undefined && Math.abs(clip.normalizeGain - 1) > 1e-4) {
    applyGain([nextLeft, nextRight], clip.normalizeGain)
  }
  const out = ctx.createBuffer(2, buffer.length, buffer.sampleRate)
  out.copyToChannel(new Float32Array(nextLeft), 0)
  out.copyToChannel(new Float32Array(nextRight), 1)
  return out
}

function scheduleClipGain(
  gain: GainNode,
  clip: TimelineClip,
  clips: TimelineClip[],
  transitions: TimelineTransition[] | undefined,
  startTime: number,
  mixStart: number,
  mixEnd: number,
  master: number,
): void {
  const steps = Math.max(2, Math.ceil((mixEnd - mixStart) * 40))
  for (let i = 0; i <= steps; i += 1) {
    const t = mixStart + ((mixEnd - mixStart) * i) / steps
    const value = master * evaluateClipProp(clip, 'volume', t) * transitionGainForClip(clip, clips, transitions, t)
    const when = Math.max(0, t - startTime)
    if (i === 0) gain.gain.setValueAtTime(value, when)
    else gain.gain.linearRampToValueAtTime(value, when)
  }
}

function resampleClipBuffer(ctx: OfflineAudioContext, buffer: AudioBuffer, clip: TimelineClip): AudioBuffer {
  const frames = Math.max(1, Math.round(clip.duration * buffer.sampleRate))
  const out = ctx.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate)
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const input = buffer.getChannelData(channel)
    const output = out.getChannelData(channel)
    for (let i = 0; i < frames; i += 1) {
      const sourceTime = sourceTimeForClip(clip, clip.start + i / buffer.sampleRate)
      const index = sourceTime * buffer.sampleRate
      const left = Math.max(0, Math.min(input.length - 1, Math.floor(index)))
      const right = Math.max(0, Math.min(input.length - 1, left + 1))
      const frac = index - left
      output[i] = (input[left] ?? 0) * (1 - frac) + (input[right] ?? 0) * frac
    }
  }
  return out
}

export async function mixTimelineAudio(options: {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  duration: number
  startTime?: number
  volume: number
  muted: boolean
  transitions?: TimelineTransition[]
  sequences?: NestedSequence[]
  normalizeTarget?: number | null
}): Promise<AudioBuffer> {
  if (options.sequences?.length) {
    const flat = flattenTimeline(options.clips, options.sequences, options.tracks, options.transitions ?? [])
    options = { ...options, clips: flat.clips, tracks: flat.tracks, transitions: flat.transitions }
  }
  const startTime = Math.max(0, options.startTime ?? 0)
  const duration = Math.max(0.1, options.duration)
  const frames = Math.max(1, Math.round(duration * SAMPLE_RATE))
  const offline = new OfflineAudioContext(2, frames, SAMPLE_RATE)
  const assets = new Map(options.assets.map((asset) => [asset.id, asset]))
  const decoded = new Map<string, AudioBuffer | null>()
  const trackBuses = new Map<string, AudioNode>()
  const master = offline.createGain()
  master.gain.value = 1
  master.connect(offline.destination)

  for (const track of options.tracks) {
    const input = offline.createGain()
    input.gain.value = trackGain(track)
    const eqed = connectEq(offline, input, clampEq(track.eq))
    const compressed = connectCompressor(offline, eqed, track.compressor ?? DEFAULT_COMPRESSOR)
    const splitter = offline.createChannelSplitter(2)
    const merger = offline.createChannelMerger(2)
    const left = offline.createGain()
    const right = offline.createGain()
    const pans = panGains(trackPan(track))
    left.gain.value = pans.left
    right.gain.value = pans.right
    compressed.connect(splitter)
    splitter.connect(left, 0)
    splitter.connect(right, 1)
    left.connect(merger, 0, 0)
    right.connect(merger, 0, 1)
    merger.connect(master)
    trackBuses.set(track.id, input)
  }

  const voiceTracks = new Set(options.tracks.filter((track) => track.role === 'voice').map((track) => track.id))
  const duckAmount = options.tracks.some((track) => track.duck || track.role === 'music') ? 0.65 : 0
  let voiceEnvelope: Float32Array | null = null
  if (duckAmount > 0 && voiceTracks.size > 0) {
    voiceEnvelope = new Float32Array(frames)
    for (const clip of options.clips) {
      if (!clip.assetId || !voiceTracks.has(clip.trackId)) continue
      const asset = assets.get(clip.assetId)
      if (!asset || asset.kind === 'image') continue
      if (!decoded.has(asset.id)) decoded.set(asset.id, await decodeAsset(asset, offline))
      const buffer = decoded.get(asset.id)
      if (!buffer) continue
      const left = buffer.getChannelData(0)
      for (let i = 0; i < frames; i += 1) {
        const timelineTime = startTime + i / SAMPLE_RATE
        if (timelineTime < clip.start || timelineTime >= clip.start + clip.duration) continue
        const sourceTime = sourceTimeForClip(clip, timelineTime)
        const index = Math.min(left.length - 1, Math.max(0, Math.round(sourceTime * buffer.sampleRate)))
        voiceEnvelope[i] = Math.max(voiceEnvelope[i], Math.abs(left[index] ?? 0))
      }
    }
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
    const transitionPad = 2
    const mixStart = Math.max(startTime, clipStart - transitionPad)
    const mixEnd = Math.min(startTime + duration, clipEnd + transitionPad)
    if (mixEnd <= mixStart) continue
    const audibleStart = Math.max(mixStart, clipStart)
    const audibleEnd = Math.min(mixEnd, clipEnd)
    if (audibleEnd <= audibleStart && !options.transitions?.some((item) => item.leftClipId === clip.id || item.rightClipId === clip.id)) {
      continue
    }

    const speed = clipSpeed(clip)
    const ramped = hasSpeedRamp(clip)
    const keepPitch = clipPreservePitch(clip) && Math.abs(speed - 1) > 1e-4 && !ramped
    let sourceBuffer = clip.reversed ? reverseAudioBuffer(offline, buffer) : buffer
    if (keepPitch) sourceBuffer = timeStretchBuffer(offline, sourceBuffer, speed)
    if (ramped) sourceBuffer = resampleClipBuffer(offline, sourceBuffer, clip)
    sourceBuffer = processClipBuffer(offline, sourceBuffer, clip)
    const source = offline.createBufferSource()
    source.buffer = sourceBuffer
    source.playbackRate.value = ramped || keepPitch ? 1 : speed
    const eqed = connectEq(offline, source, clampEq(clip.eq))
    const compressed = connectCompressor(offline, eqed, clip.compressor ?? DEFAULT_COMPRESSOR)
    const gain = offline.createGain()
    const volume = options.muted ? 0 : options.volume
    scheduleClipGain(gain, clip, options.clips, options.transitions, startTime, Math.max(startTime, clipStart), Math.min(startTime + duration, clipEnd), volume)
    compressed.connect(gain)
    const track = options.tracks.find((item) => item.id === clip.trackId)
    if (voiceEnvelope && duckAmount > 0 && (track?.duck || track?.role === 'music')) {
      const duck = offline.createGain()
      const steps = Math.max(2, Math.ceil(duration * 40))
      for (let i = 0; i <= steps; i += 1) {
        const index = Math.min(voiceEnvelope.length - 1, Math.round((i / steps) * (voiceEnvelope.length - 1)))
        const value = duckingGain({ enabled: true, amount: duckAmount, voiceEnergy: voiceEnvelope[index] ?? 0, threshold: 0.03 })
        const when = (duration * i) / steps
        if (i === 0) duck.gain.setValueAtTime(value, when)
        else duck.gain.linearRampToValueAtTime(value, when)
      }
      gain.connect(duck)
      duck.connect(trackBuses.get(clip.trackId) ?? master)
    } else {
      gain.connect(trackBuses.get(clip.trackId) ?? master)
    }

    const playStart = Math.max(startTime, clipStart)
    const playEnd = Math.min(startTime + duration, clipEnd)
    if (playEnd <= playStart) continue
    const localStart = playStart - clip.start
    const playDuration = playEnd - playStart
    const sourceTime = ramped
      ? localStart
      : clip.reversed
        ? clip.trimOut - localStart * speed
        : clip.trimIn + localStart * speed
    const sourceOffset = ramped
      ? localStart
      : clip.reversed
        ? reversedBufferOffset(sourceBuffer.duration, keepPitch ? sourceTime / speed : sourceTime)
        : (keepPitch ? sourceTime / speed : sourceTime)
    const sourceDuration = ramped || keepPitch ? playDuration : playDuration * speed
    source.start(playStart - startTime, Math.max(0, sourceOffset), sourceDuration)
  }

  let rendered = await offline.startRendering()

  if (options.normalizeTarget != null && Number.isFinite(options.normalizeTarget)) {
    const measured = measureLufs([rendered.getChannelData(0), rendered.getChannelData(1)], rendered.sampleRate)
    applyGain([rendered.getChannelData(0), rendered.getChannelData(1)], loudnessGain(measured, options.normalizeTarget))
  }

  return rendered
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

export async function measureClipLoudness(
  clip: TimelineClip,
  assets: MediaAsset[],
  tracks: Track[],
): Promise<{ measured: number; target: number; gain: number }> {
  const mixed = await mixTimelineAudio({
    clips: [clip],
    assets,
    tracks,
    duration: Math.max(0.1, clip.duration),
    startTime: clip.start,
    volume: 1,
    muted: false,
  })
  const measured = measureLufs([mixed.getChannelData(0), mixed.getChannelData(1)], mixed.sampleRate)
  const target = -14
  return { measured, target, gain: loudnessGain(measured, target) }
}
