import type { TimelineClip, Track } from '../types'

export const MAX_CLIP_VOLUME = 4
export const CHANNEL_MODES = ['stereo', 'mono', 'left', 'right', 'swap'] as const
export type ChannelMode = (typeof CHANNEL_MODES)[number]

export function isChannelMode(value: unknown): value is ChannelMode {
  return typeof value === 'string' && (CHANNEL_MODES as readonly string[]).includes(value)
}

export function clampClipVolume(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_CLIP_VOLUME, Math.max(0, value))
}

export function volumeDecibels(volume: number): number {
  if (volume <= 0) return Number.NEGATIVE_INFINITY
  return 20 * Math.log10(volume)
}

export function formatVolumeLabel(volume: number): string {
  const percent = `${Math.round(volume * 100)}%`
  if (volume <= 0) return `${percent} (−∞ dB)`
  const db = volumeDecibels(volume)
  const signed = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`
  return `${percent} (${signed})`
}

export function snapVolumeDetent(volume: number, threshold = 0.03): number {
  return Math.abs(volume - 1) <= threshold ? 1 : volume
}

/** Soft-knee limiter so boosted clips do not hard-clip at 0 dBFS. */
export function limitSample(sample: number, ceiling = 0.99): number {
  const peak = Math.abs(sample)
  if (peak <= ceiling) return sample
  const extra = peak - ceiling
  const limited = ceiling + (1 - ceiling) * Math.tanh(extra / (1 - ceiling))
  return Math.sign(sample) * Math.min(1, limited)
}

export function mapChannels(
  left: number,
  right: number,
  mode: ChannelMode,
): [number, number] {
  if (mode === 'mono') {
    const mixed = (left + right) / 2
    return [mixed, mixed]
  }
  if (mode === 'left') return [left, left]
  if (mode === 'right') return [right, right]
  if (mode === 'swap') return [right, left]
  return [left, right]
}

export function trackIsAudible(track: Track, tracks: Track[]): boolean {
  const anySolo = tracks.some((item) => item.solo)
  if (anySolo) return Boolean(track.solo)
  return !track.muted
}

export function clipIsAudible(clip: TimelineClip, tracks: Track[]): boolean {
  if (clip.disabled) return false
  if (clip.muteEmbeddedAudio) return false
  const track = tracks.find((item) => item.id === clip.trackId)
  if (!track) return true
  return trackIsAudible(track, tracks)
}

export function connectChannelMode(
  ctx: AudioContext,
  input: AudioNode,
  mode: ChannelMode,
): AudioNode {
  if (mode === 'stereo') return input
  const splitter = ctx.createChannelSplitter(2)
  const merger = ctx.createChannelMerger(2)
  input.connect(splitter)

  if (mode === 'swap') {
    splitter.connect(merger, 0, 1)
    splitter.connect(merger, 1, 0)
    return merger
  }

  const gainL = ctx.createGain()
  const gainR = ctx.createGain()
  if (mode === 'mono') {
    gainL.gain.value = 0.5
    gainR.gain.value = 0.5
    splitter.connect(gainL, 0)
    splitter.connect(gainR, 1)
    gainL.connect(merger, 0, 0)
    gainR.connect(merger, 0, 0)
    gainL.connect(merger, 0, 1)
    gainR.connect(merger, 0, 1)
    return merger
  }

  const channel = mode === 'right' ? 1 : 0
  splitter.connect(merger, channel, 0)
  splitter.connect(merger, channel, 1)
  return merger
}

export function createLimiter(ctx: AudioContext): DynamicsCompressorNode {
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -1.5
  limiter.knee.value = 4
  limiter.ratio.value = 12
  limiter.attack.value = 0.003
  limiter.release.value = 0.12
  return limiter
}
