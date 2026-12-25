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
  objectUrl: string
  size: number
}

export interface Track {
  id: string
  kind: TrackKind
  name: string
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
  opacity: number
  text?: string
  fontSize?: number
  color?: string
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
}

export const PROJECT_WIDTH = 1280
export const PROJECT_HEIGHT = 720
export const DEFAULT_IMAGE_DURATION = 5
export const MIN_CLIP_DURATION = 0.1
