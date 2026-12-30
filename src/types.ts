export type MediaKind = 'video' | 'audio' | 'image'
export type ClipKind = 'video' | 'audio' | 'image' | 'text' | 'generated'
export type TrackKind = 'video' | 'text' | 'audio'

export interface MediaAsset {
  id: string
  name: string
  kind: MediaKind
  mimeType: string
  duration: number
  width?: number
  height?: number
  channelCount?: number
  objectUrl: string
  size: number
}

export interface Track {
  id: string
  kind: TrackKind
  name: string
  muted?: boolean
  solo?: boolean
}

export interface TimelineMarker {
  id: string
  time: number
  label: string
  color: string
}

export interface TimelineClip {
  id: string
  trackId: string
  assetId?: string
  kind: ClipKind
  name: string
  start: number
  duration: number
  trimIn: number
  trimOut: number
  volume: number
  channels?: 'stereo' | 'mono' | 'left' | 'right' | 'swap'
  opacity: number
  fadeInRange?: [number, number]
  fadeOutRange?: [number, number]
  fadeIn?: number
  fadeOut?: number
  text?: string
  fontSize?: number
  color?: string
  /** Colour label of the clip block in the timeline (#231). */
  labelColor?: string
  x?: number
  y?: number
}

export interface ProjectSnapshot {
  version: 1
  projectName: string
  width: number
  height: number
  assets: Array<Omit<MediaAsset, 'objectUrl'>>
  clips: TimelineClip[]
  tracks: Track[]
  markers?: TimelineMarker[]
  pxPerSecond?: number
  zoomMode?: 'fit' | 'manual'
  timelineScrollLeft?: number
}

export interface AspectPreset {
  id: string
  label: string
  shortLabel: string
  width: number
  height: number
}

export const ASPECT_PRESETS: AspectPreset[] = [
  { id: '16:9-720', label: '16:9 (1280×720)', shortLabel: '16:9 720p', width: 1280, height: 720 },
  { id: '16:9-1080', label: '16:9 (1920×1080)', shortLabel: '16:9 1080p', width: 1920, height: 1080 },
  { id: '9:16', label: '9:16 Reels / Shorts (1080×1920)', shortLabel: '9:16', width: 1080, height: 1920 },
  { id: '1:1', label: '1:1 Square (1080×1080)', shortLabel: '1:1', width: 1080, height: 1080 },
]

export const PROJECT_WIDTH = 1280
export const PROJECT_HEIGHT = 720
export const DEFAULT_IMAGE_DURATION = 5
export const MIN_CLIP_DURATION = 0.1
