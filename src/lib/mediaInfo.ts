import type { MediaAsset } from '../types'
import { formatDuration } from './time'

export const UNKNOWN = 'Unknown'

export interface MediaInfoRow {
  label: string
  value: string
}

const SIZE_UNITS = ['KB', 'MB', 'GB', 'TB']

const VIDEO_CODECS = ['avc1', 'avc3', 'hvc1', 'hev1', 'vp08', 'vp8', 'vp09', 'vp9', 'av01', 'theora']

const AUDIO_CODECS = ['mp4a', 'opus', 'vorbis', 'flac', 'pcm', 'ac-3', 'ec-3', 'alac', 'speex', 'mp3', 'mp4a.40']

/** Human readable file size, `Unknown` when the browser did not report one. */
export function formatFileSize(size: number | undefined): string {
  if (size === undefined || !Number.isFinite(size) || size <= 0) return UNKNOWN
  if (size < 1024) return `${Math.round(size)} B`
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const rounded = value >= 100 ? Math.round(value).toString() : value.toFixed(1)
  return `${rounded} ${SIZE_UNITS[unit]}`
}

function isVideoCodec(codec: string): boolean {
  const name = codec.toLowerCase()
  return VIDEO_CODECS.some((known) => name.startsWith(known))
}

function isAudioCodec(codec: string): boolean {
  const name = codec.toLowerCase()
  return AUDIO_CODECS.some((known) => name.startsWith(known))
}

/**
 * Codecs the browser reported in the media type, as in
 * `video/mp4; codecs="avc1.42E01E,mp4a.40.2"`. Most imported files carry none,
 * so an absent codec is `Unknown`, never a guess.
 */
export function parseCodecs(mimeType: string | undefined): { video: string; audio: string } {
  const match = /codecs="?([^";]+)"?/i.exec(mimeType ?? '')
  const codecs = match ? match[1].split(',').map((codec) => codec.trim()).filter(Boolean) : []
  return {
    video: codecs.find(isVideoCodec) ?? UNKNOWN,
    audio: codecs.find(isAudioCodec) ?? UNKNOWN,
  }
}

function formatResolution(asset: MediaAsset): string {
  const { width, height } = asset
  if (width === undefined || height === undefined) return UNKNOWN
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return UNKNOWN
  return `${Math.round(width)}×${Math.round(height)}`
}

function formatLength(asset: MediaAsset): string {
  if (!Number.isFinite(asset.duration) || asset.duration <= 0) return UNKNOWN
  return formatDuration(asset.duration)
}

/** Rows for the Media info section: only what the file and the browser actually report. */
export function buildMediaInfo(asset: MediaAsset): MediaInfoRow[] {
  const rows: MediaInfoRow[] = [
    { label: 'File name', value: asset.name || UNKNOWN },
    { label: 'Type', value: asset.mimeType || UNKNOWN },
    { label: 'Size', value: formatFileSize(asset.size) },
  ]
  if (asset.kind !== 'image') {
    rows.push({ label: 'Duration', value: formatLength(asset) })
  }
  if (asset.kind !== 'audio') {
    rows.push({ label: 'Resolution', value: formatResolution(asset) })
  }
  if (asset.kind === 'video') {
    const fps = asset.frameRate
    const fpsLabel = fps === undefined || !Number.isFinite(fps)
      ? UNKNOWN
      : `${fps}${asset.frameRateApprox ? ' approx.' : ''} fps`
    rows.push({ label: 'Frame rate', value: fpsLabel })
    rows.push({ label: 'Video codec', value: asset.videoCodec || parseCodecs(asset.mimeType).video })
  }
  if (asset.kind !== 'image') {
    rows.push({ label: 'Audio codec', value: asset.audioCodec || parseCodecs(asset.mimeType).audio })
  }
  if (asset.kind === 'audio' || asset.kind === 'video') {
    if (asset.kind === 'audio') {
      rows.push({
        label: 'Sample rate',
        value: asset.sampleRate === undefined ? UNKNOWN : `${asset.sampleRate} Hz`,
      })
    }
    rows.push({
      label: 'Channels',
      value: asset.channelCount === undefined ? UNKNOWN : String(asset.channelCount),
    })
  }
  return rows
}

/** Plain text for a bug report: labels and values only, no paths and no object URLs. */
export function mediaInfoText(asset: MediaAsset): string {
  const lines = ['Media info', ...buildMediaInfo(asset).map((row) => `${row.label}: ${row.value}`)]
  return lines.join('\n')
}

export type CopyStatus = 'idle' | 'copied' | 'failed'

/** Copy the details as plain text, without the file path or the object URL. */
export async function copyMediaInfo(asset: MediaAsset): Promise<CopyStatus> {
  try {
    await navigator.clipboard.writeText(mediaInfoText(asset))
    return 'copied'
  } catch {
    return 'failed'
  }
}
