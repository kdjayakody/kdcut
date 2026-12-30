export const TARGET_SIZE_AUDIO_BITRATE = 128_000
export const TARGET_SIZE_OVERHEAD = 0.04
export const MIN_TARGET_VIDEO_BITRATE = 250_000
export const TARGET_SIZE_PRESETS_MB = [10, 25, 50] as const

export interface TargetSizePlan {
  targetBytes: number
  durationSec: number
  audioBitrate: number
  videoBitrate: number
  estimatedBytes: number
  impossible: boolean
  warning: string | null
  recommendLowerResolution: boolean
  recommendLowerFrameRate: boolean
}

export function planTargetSize(options: {
  durationSec: number
  targetBytes: number
  hasAudio?: boolean
  audioBitrate?: number
  width: number
  height: number
  frameRate: number
  bitrateControl?: boolean
}): TargetSizePlan {
  const durationSec = Math.max(0.1, options.durationSec)
  const targetBytes = Math.max(1, options.targetBytes)
  const audioBitrate = options.hasAudio === false ? 0 : (options.audioBitrate ?? TARGET_SIZE_AUDIO_BITRATE)
  const usableBits = targetBytes * 8 * (1 - TARGET_SIZE_OVERHEAD)
  const videoBitrate = Math.floor(usableBits / durationSec - audioBitrate)
  const estimatedBytes = Math.ceil(durationSec * (Math.max(0, videoBitrate) + audioBitrate) / 8 / (1 - TARGET_SIZE_OVERHEAD))
  const pixels = options.width * options.height
  const bitsPerPixel = videoBitrate / Math.max(1, pixels * options.frameRate)
  const recommendLowerResolution = videoBitrate < MIN_TARGET_VIDEO_BITRATE || bitsPerPixel < 0.04
  const recommendLowerFrameRate = options.frameRate > 30 && bitsPerPixel < 0.05
  let warning: string | null = null
  let impossible = false

  if (options.bitrateControl === false) {
    impossible = true
    warning = 'This encoder cannot control bitrate well enough for a target file size. Use a quality preset instead.'
  } else if (videoBitrate < 80_000) {
    impossible = true
    warning = `A ${formatTargetMegabytes(targetBytes)} target is too small for ${durationSec.toFixed(1)} seconds of video. Choose a larger size, a shorter range, or a lower resolution.`
  } else if (recommendLowerResolution || recommendLowerFrameRate) {
    warning = 'The calculated bitrate is low for this resolution and frame rate. A smaller size or lower frame rate will look better.'
  }

  return {
    targetBytes,
    durationSec,
    audioBitrate,
    videoBitrate: Math.max(0, videoBitrate),
    estimatedBytes,
    impossible,
    warning,
    recommendLowerResolution,
    recommendLowerFrameRate,
  }
}

export function retryVideoBitrate(plan: TargetSizePlan, actualBytes: number): number {
  if (actualBytes <= plan.targetBytes) return plan.videoBitrate
  const ratio = plan.targetBytes / Math.max(1, actualBytes)
  return Math.max(80_000, Math.floor(plan.videoBitrate * ratio * 0.92))
}

export function formatTargetMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`
}

export function targetBytesFromMegabytes(megabytes: number): number {
  return Math.max(1, Math.round(megabytes * 1024 * 1024))
}
