import { PROJECT_HEIGHT, PROJECT_WIDTH } from '../types'
import { clampFades, supportsVisualFade } from './fade'
import { loadMediaBlob } from './mediaStore'
import { currentProjectId, historyKey, snapshotKey } from './projectCatalog'
import type { MediaAsset, ProjectSnapshot, TimelineClip, TimelineMarker, Track } from '../types'

const STORAGE_KEY = 'kdcut.project.v1'
const HISTORY_KEY = 'kdcut.project.history.v1'
const MAX_SAVED_HISTORY = 50

export type SavedHistoryEntry =
  | TimelineClip[]
  | { width: number; height: number }
  | { markers: TimelineMarker[] }
  | { clips: TimelineClip[]; fromId: string; toId: string }
  | { tracks: Track[] }
  | {
      kind: 'editor'
      label: string
      clips: TimelineClip[]
      tracks: Track[]
      markers: TimelineMarker[]
      transitions?: import('../types').TimelineTransition[]
      playhead: number
      frameRate: number
      inPoint: number | null
      outPoint: number | null
      ripple: boolean
    }

export interface SavedProjectHistory {
  version: 1
  past: SavedHistoryEntry[]
  future: SavedHistoryEntry[]
}

function activeSnapshotKey(): string {
  const id = currentProjectId()
  return id ? snapshotKey(id) : STORAGE_KEY
}

function activeHistoryKey(): string {
  const id = currentProjectId()
  return id ? historyKey(id) : HISTORY_KEY
}

export function saveProjectSnapshot(snapshot: ProjectSnapshot): boolean {
  try {
    const json = JSON.stringify(snapshot)
    localStorage.setItem(STORAGE_KEY, json)
    const id = currentProjectId()
    if (id) localStorage.setItem(snapshotKey(id), json)
    return true
  } catch {
    return false
  }
}

export function loadProjectSnapshot(): ProjectSnapshot | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(activeSnapshotKey()) ?? localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as ProjectSnapshot
    if (parsed.version !== 1) return null
    const collections = [parsed.assets, parsed.clips, parsed.tracks]
    for (const items of collections) {
      if (!Array.isArray(items) || items.some((item) => typeof item?.id !== 'string')) {
        return null
      }
    }
    if (![parsed.width, parsed.height].every(size => Number.isSafeInteger(size) && size > 0)) {
      parsed.width = PROJECT_WIDTH
      parsed.height = PROJECT_HEIGHT
    }
    if (typeof parsed.projectName !== 'string') parsed.projectName = 'Untitled project'
    if (parsed.pxPerSecond !== undefined) {
      const zoom = typeof parsed.pxPerSecond === 'string' ? Number(parsed.pxPerSecond) : parsed.pxPerSecond
      parsed.pxPerSecond = Number.isFinite(zoom) && zoom > 0 ? zoom : undefined
    }
    if (parsed.zoomMode !== 'fit' && parsed.zoomMode !== 'manual') delete parsed.zoomMode
    if (parsed.frameRate !== undefined && (typeof parsed.frameRate !== 'number' || !Number.isFinite(parsed.frameRate))) {
      delete parsed.frameRate
    }
    if (parsed.ripple !== undefined) parsed.ripple = Boolean(parsed.ripple)
    if (parsed.timelineScrollLeft !== undefined) {
      const left = typeof parsed.timelineScrollLeft === 'string'
        ? Number(parsed.timelineScrollLeft)
        : parsed.timelineScrollLeft
      parsed.timelineScrollLeft = Number.isFinite(left) && left >= 0 ? left : undefined
    }
    for (const clip of parsed.clips) {
      const start = typeof clip.start === 'string' ? Number(clip.start) : clip.start
      clip.start = Number.isFinite(start) && start >= 0 ? start : 0
      const volume = typeof clip.volume === 'string' ? Number(clip.volume) : clip.volume
      clip.volume = Number.isFinite(volume) ? Math.min(4, Math.max(0, volume)) : 1
      if (clip.channels !== 'mono' && clip.channels !== 'left' && clip.channels !== 'right' && clip.channels !== 'swap') {
        delete clip.channels
      }
      if (supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)) {
        const rawIn = typeof clip.fadeIn === 'string' ? Number(clip.fadeIn) : clip.fadeIn
        const rawOut = typeof clip.fadeOut === 'string' ? Number(clip.fadeOut) : clip.fadeOut
        const duration = typeof clip.duration === 'string' ? Number(clip.duration) : clip.duration
        const clamped = clampFades(rawIn, rawOut, duration)
        clip.fadeIn = clamped.fadeIn
        clip.fadeOut = clamped.fadeOut
      }
    }
    if (parsed.transitions !== undefined && !Array.isArray(parsed.transitions)) {
      delete parsed.transitions
    }
    if (parsed.markers !== undefined) {
      if (Array.isArray(parsed.markers)) {
        parsed.markers = parsed.markers
          .filter((marker) => typeof marker?.id === 'string')
          .map((marker) => {
            const time = typeof marker.time === 'string' ? Number(marker.time) : marker.time
            return {
              id: marker.id,
              time: Number.isFinite(time) && time >= 0 ? time : 0,
              label: typeof marker.label === 'string' ? marker.label : 'Marker',
              color: typeof marker.color === 'string' ? marker.color : '#ff6b4a',
            }
          })
      } else {
        delete parsed.markers
      }
    }
    return parsed
  } catch {
    return null
  }
}

export function clearProjectSnapshot(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
    const id = currentProjectId()
    if (id) localStorage.removeItem(snapshotKey(id))
  } catch {
    // Ignore storage access errors.
  }
  clearProjectHistory()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function sanitizeClip(value: unknown, assetIds: Set<string>): TimelineClip | 'missing-asset' | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.trackId !== 'string') return null
  if (typeof value.kind !== 'string') return null
  const assetId = typeof value.assetId === 'string' ? value.assetId : undefined
  if (assetId && !assetIds.has(assetId) && value.kind !== 'text' && value.kind !== 'generated') {
    return 'missing-asset'
  }
  return value as unknown as TimelineClip
}

function sanitizeClips(value: unknown, assetIds: Set<string>): TimelineClip[] | null {
  if (!Array.isArray(value)) return null
  const clips: TimelineClip[] = []
  for (const item of value) {
    const clip = sanitizeClip(item, assetIds)
    if (clip === 'missing-asset') continue
    if (!clip) return null
    clips.push(clip)
  }
  return clips
}

function sanitizeMarker(value: unknown): TimelineMarker | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null
  const time = typeof value.time === 'string' ? Number(value.time) : value.time
  return {
    id: value.id,
    time: typeof time === 'number' && Number.isFinite(time) && time >= 0 ? time : 0,
    label: typeof value.label === 'string' ? value.label : 'Marker',
    color: typeof value.color === 'string' ? value.color : '#ff6b4a',
  }
}

function sanitizeHistoryEntry(value: unknown, assetIds: Set<string>): SavedHistoryEntry | null {
  if (Array.isArray(value)) return sanitizeClips(value, assetIds)
  if (!isRecord(value)) return null
  if (Array.isArray(value.markers) && value.clips === undefined && value.width === undefined) {
    const markers: TimelineMarker[] = []
    for (const item of value.markers) {
      const marker = sanitizeMarker(item)
      if (!marker) return null
      markers.push(marker)
    }
    return { markers }
  }
  if (typeof value.fromId === 'string' && typeof value.toId === 'string') {
    const clips = sanitizeClips(value.clips, assetIds)
    if (!clips) return null
    const ids = new Set(clips.map((clip) => clip.id))
    // Undo snapshots store the pre-split clip, while redo snapshots store the split result.
    if (!value.fromId || !value.toId || (!ids.has(value.fromId) && !ids.has(value.toId))) {
      return { clips, fromId: '', toId: '' }
    }
    return { clips, fromId: value.fromId, toId: value.toId }
  }
  if (value.kind === 'editor') {
    const clips = sanitizeClips(value.clips, assetIds)
    if (!clips || !Array.isArray(value.tracks) || !Array.isArray(value.markers)) return null
    return {
      kind: 'editor',
      label: typeof value.label === 'string' ? value.label : 'Edit',
      clips,
      tracks: value.tracks as Track[],
      markers: (value.markers as TimelineMarker[]).filter((marker) => typeof marker?.id === 'string'),
      transitions: Array.isArray(value.transitions) ? value.transitions as import('../types').TimelineTransition[] : [],
      playhead: typeof value.playhead === 'number' ? value.playhead : 0,
      frameRate: typeof value.frameRate === 'number' ? value.frameRate : 30,
      inPoint: typeof value.inPoint === 'number' ? value.inPoint : null,
      outPoint: typeof value.outPoint === 'number' ? value.outPoint : null,
      ripple: value.ripple === true,
    }
  }
  if (Array.isArray(value.tracks) && value.clips === undefined && value.markers === undefined) {
    const tracks: Track[] = []
    for (const item of value.tracks) {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') return null
      if (item.kind !== 'video' && item.kind !== 'text' && item.kind !== 'audio') return null
      tracks.push({
        id: item.id,
        kind: item.kind,
        name: item.name,
        muted: item.muted === true,
        solo: item.solo === true,
      })
    }
    return { tracks }
  }
  if (typeof value.width === 'number' && typeof value.height === 'number') {
    if (!Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height)) return null
    if (value.width <= 0 || value.height <= 0) return null
    return { width: value.width, height: value.height }
  }
  return null
}

function boundHistory(entries: SavedHistoryEntry[]): SavedHistoryEntry[] {
  return entries.length > MAX_SAVED_HISTORY ? entries.slice(entries.length - MAX_SAVED_HISTORY) : entries
}

export function saveProjectHistory(history: SavedProjectHistory): boolean {
  try {
    const payload = JSON.stringify({
      version: 1,
      past: boundHistory(history.past),
      future: boundHistory(history.future),
    })
    localStorage.setItem(HISTORY_KEY, payload)
    const id = currentProjectId()
    if (id) localStorage.setItem(historyKey(id), payload)
    return true
  } catch {
    return false
  }
}

export function loadProjectHistory(assetIds: Iterable<string> = []): SavedProjectHistory | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(activeHistoryKey()) ?? localStorage.getItem(HISTORY_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed) || parsed.version !== 1) return null
    if (!Array.isArray(parsed.past) || !Array.isArray(parsed.future)) return null
    const ids = new Set(assetIds)
    const past: SavedHistoryEntry[] = []
    const future: SavedHistoryEntry[] = []
    for (const entry of parsed.past) {
      const sanitized = sanitizeHistoryEntry(entry, ids)
      if (!sanitized) return null
      if ('fromId' in sanitized && (!sanitized.fromId || !sanitized.toId)) continue
      past.push(sanitized)
    }
    for (const entry of parsed.future) {
      const sanitized = sanitizeHistoryEntry(entry, ids)
      if (!sanitized) return null
      if ('fromId' in sanitized && (!sanitized.fromId || !sanitized.toId)) continue
      future.push(sanitized)
    }
    return { version: 1, past: boundHistory(past), future: boundHistory(future) }
  } catch {
    return null
  }
}

export function clearProjectHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
    const id = currentProjectId()
    if (id) localStorage.removeItem(historyKey(id))
  } catch {
    // Ignore storage access errors.
  }
}

export async function rehydrateAssets(
  assets: ProjectSnapshot['assets'],
): Promise<MediaAsset[]> {
  const records = await Promise.all(assets.map(asset => loadMediaBlob(asset.id)))
  const loaded: MediaAsset[] = []
  try {
    assets.forEach((asset, index) => {
      const stored = records[index]
      if (stored) loaded.push({ ...asset, objectUrl: URL.createObjectURL(stored.blob), offline: false })
      else loaded.push({ ...asset, objectUrl: '', offline: true })
    })
    return loaded
  } catch (error) {
    for (const asset of loaded) URL.revokeObjectURL(asset.objectUrl)
    throw error
  }
}
