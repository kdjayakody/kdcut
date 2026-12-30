import { demuxMp4, looksLikeMp4 } from './mp4Demux'
import { demuxWebm, looksLikeWebm } from './webmDemux'
import type { DemuxedMedia } from './types'

export type { DemuxedMedia, DemuxSample, DemuxVideoTrack, DemuxAudioTrack } from './types'
export { findSampleIndex, keyframeIndexAtOrBefore } from './types'

export function sniffContainer(bytes: Uint8Array, mimeType = ''): 'mp4' | 'webm' | null {
  if (looksLikeWebm(bytes) || mimeType.includes('webm') || mimeType.includes('matroska')) return 'webm'
  if (looksLikeMp4(bytes) || mimeType.includes('mp4') || mimeType.includes('quicktime')) return 'mp4'
  return null
}

export function demuxMedia(buffer: ArrayBuffer, mimeType = ''): DemuxedMedia {
  const bytes = new Uint8Array(buffer)
  const container = sniffContainer(bytes, mimeType)
  if (container === 'webm') return demuxWebm(buffer)
  if (container === 'mp4') return demuxMp4(buffer)
  throw new Error('This file is not a supported MP4 or WebM container.')
}
