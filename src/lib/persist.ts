import { loadMediaBlob } from './idb'
import type { MediaAsset, ProjectSnapshot } from '../types'

const STORAGE_KEY = 'kdcut.project.v1'

export function saveProjectSnapshot(snapshot: ProjectSnapshot): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
}

export function loadProjectSnapshot(): ProjectSnapshot | null {
  const raw = localStorage.getItem(STORAGE_KEY)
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
  localStorage.removeItem(STORAGE_KEY)
}

export async function rehydrateAssets(
  assets: ProjectSnapshot['assets'],
): Promise<MediaAsset[]> {
  const restored: MediaAsset[] = []
  for (const asset of assets) {
    const stored = await loadMediaBlob(asset.id)
    if (!stored) continue
    restored.push({
      ...asset,
      objectUrl: URL.createObjectURL(stored.blob),
    })
  }
  return restored
}
