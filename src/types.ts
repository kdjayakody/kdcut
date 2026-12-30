import type { ClipKeyframes } from './lib/keyframes'
import type { VoiceEffectSettings } from './lib/audioDsp'
import type { TimelineTransition } from './lib/transitions'

export type MediaKind = 'video' | 'audio' | 'image'
export type ClipKind = 'video' | 'audio' | 'image' | 'text' | 'generated'
export type TrackKind = 'video' | 'text' | 'audio'
export type FitMode = 'fit' | 'fill'
export type { ClipKeyframes, TimelineTransition, VoiceEffectSettings }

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
  locked?: boolean
  hidden?: boolean
  eq?: { low: number; mid: number; high: number }
  compressor?: {
    enabled: boolean
    threshold: number
    ratio: number
    attack: number
    release: number
    makeup: number
  }
  gain?: number
  pan?: number
  role?: 'voice' | 'music'
  duck?: boolean
  /** Optional track colour stripe from the clip label palette. */
  color?: string
  /** Timeline row height in CSS pixels. */
  height?: number
  collapsed?: boolean
}

export interface TimelineMarker {
  id: string
  time: number
  label: string
  color: string
}

export interface ClipCrop {
  x: number
  y: number
  w: number
  h: number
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
  /** When true the clip stays on the timeline but is skipped in preview and export. */
  disabled?: boolean
  /** User group used to select, move and delete related clips together. */
  groupId?: string
  x?: number
  y?: number
  scale?: number
  rotation?: number
  crop?: ClipCrop
  fit?: FitMode
  reversed?: boolean
  /** Playback speed multiplier. Timeline duration is the source span divided by this value. */
  speed?: number
  /** Keep audio pitch natural when speed is not 1. Defaults to true. */
  preservePitch?: boolean
  eq?: { low: number; mid: number; high: number }
  compressor?: {
    enabled: boolean
    threshold: number
    ratio: number
    attack: number
    release: number
    makeup: number
  }
  /** When true, a video clip does not play its own audio (after detach). */
  muteEmbeddedAudio?: boolean
  linkGroupId?: string
  keyframes?: ClipKeyframes
  denoiseLuma?: number
  denoiseChroma?: number
  voice?: VoiceEffectSettings
  audioDenoise?: number
  normalizeGain?: number
  enhanceScale?: 1 | 2 | 4
  slowMoMode?: 'sample' | 'blend' | 'flow'
  stabilize?: { enabled: boolean; strength: number; crop: number }
  stabilizeCache?: string
  multicamGroupId?: string
  multicamAngle?: number
}

export const PROJECT_FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const
export type ProjectFrameRate = (typeof PROJECT_FRAME_RATES)[number]
export const DEFAULT_FRAME_RATE: ProjectFrameRate = 30

export interface ProjectSnapshot {
  version: 1
  projectName: string
  width: number
  height: number
  assets: Array<Omit<MediaAsset, 'objectUrl'>>
  clips: TimelineClip[]
  tracks: Track[]
  markers?: TimelineMarker[]
  transitions?: TimelineTransition[]
  pxPerSecond?: number
  zoomMode?: 'fit' | 'manual'
  timelineScrollLeft?: number
  frameRate?: number
  inPoint?: number | null
  outPoint?: number | null
  ripple?: boolean
  /** Custom names for colour labels, keyed by palette id. */
  labelNames?: Record<string, string>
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
export const DEFAULT_FREEZE_DURATION = 2
