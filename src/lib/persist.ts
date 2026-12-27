import { PROJECT_HEIGHT, PROJECT_WIDTH } from '../types'
import { clampFades, supportsVisualFade } from './fade'
import { loadMediaBlob } from './idb'
import type { MediaAsset, ProjectSnapshot } from '../types'

const STORAGE_KEY = 'kdcut.project.v1'

export function saveProjectSnapshot(snapshot: ProjectSnapshot): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
    return true
  } catch {
    return false
  }
}

export function loadProjectSnapshot(): ProjectSnapshot | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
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
    for (const clip of parsed.clips) {
      const start = typeof clip.start === 'string' ? Number(clip.start) : clip.start
      clip.start = Number.isFinite(start) && start >= 0 ? start : 0
      if (supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)) {
        const rawIn = typeof clip.fadeIn === 'string' ? Number(clip.fadeIn) : clip.fadeIn
        const rawOut = typeof clip.fadeOut === 'string' ? Number(clip.fadeOut) : clip.fadeOut
        const duration = typeof clip.duration === 'string' ? Number(clip.duration) : clip.duration
        const clamped = clampFades(rawIn, rawOut, duration)
        clip.fadeIn = clamped.fadeIn
        clip.fadeOut = clamped.fadeOut
      }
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
      if (stored) loaded.push({ ...asset, objectUrl: URL.createObjectURL(stored.blob) })
    })
    return loaded
  } catch (error) {
    for (const asset of loaded) URL.revokeObjectURL(asset.objectUrl)
    throw error
  }
}
