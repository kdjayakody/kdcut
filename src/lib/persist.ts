import { loadMediaBlob } from './idb'
import type { MediaAsset, ProjectSnapshot } from '../types'

const STORAGE_KEY = 'kdcut.project.v1'

export function saveProjectSnapshot(snapshot: ProjectSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
  } catch {
    // Ignore storage quota or private browsing errors.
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
  const loaded = await Promise.all(
    assets.map(async (asset) => {
      const stored = await loadMediaBlob(asset.id)
      if (!stored) return null
      return {
        ...asset,
        objectUrl: URL.createObjectURL(stored.blob),
      }
    }),
  )
  return loaded.filter((asset): asset is MediaAsset => asset !== null)
}
