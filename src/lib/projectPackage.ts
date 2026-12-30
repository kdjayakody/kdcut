import type { ProjectSnapshot } from '../types'
import { loadMediaBlob, saveMediaBlob } from './mediaStore'
import { buildStoreZipFromBlobs, readZipEntries } from './zipArchive'

export const PACKAGE_FORMAT = 'kdcut'
export const PACKAGE_FORMAT_VERSION = 1
const MAX_PACKAGE_BYTES = 8 * 1024 * 1024 * 1024

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT
  formatVersion: number
  createdAt: string
}

export function validateSnapshot(value: unknown): ProjectSnapshot {
  const raw = JSON.stringify(value)
  const parsed = JSON.parse(raw) as ProjectSnapshot
  const checked = loadProjectSnapshotFromObject(parsed)
  if (!checked) throw new Error('This project file is damaged or incomplete.')
  return checked
}

function loadProjectSnapshotFromObject(parsed: ProjectSnapshot): ProjectSnapshot | null {
  if (!parsed || parsed.version !== 1) return null
  const collections = [parsed.assets, parsed.clips, parsed.tracks]
  for (const items of collections) {
    if (!Array.isArray(items) || items.some((item) => typeof item?.id !== 'string')) return null
  }
  return parsed
}

export async function exportProjectPackage(snapshot: ProjectSnapshot): Promise<Blob> {
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
  }
  const entries = [
    { name: 'manifest.json', blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) },
    { name: 'project.json', blob: new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }) },
  ]
  for (const asset of snapshot.assets) {
    const stored = await loadMediaBlob(asset.id)
    if (!stored) continue
    const safeName = asset.name.replace(/[\\/]/g, '_')
    entries.push({ name: `media/${asset.id}/${safeName}`, blob: stored.blob })
  }
  return buildStoreZipFromBlobs(entries)
}

export async function importProjectPackage(file: Blob): Promise<{ snapshot: ProjectSnapshot; missing: string[] }> {
  if (file.size > MAX_PACKAGE_BYTES) throw new Error('This project package is too large to open.')
  let entries
  try {
    entries = await readZipEntries(file)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'This project package could not be read.'
    throw new Error(message)
  }
  const manifestEntry = entries.find((entry) => entry.name === 'manifest.json')
  const projectEntry = entries.find((entry) => entry.name === 'project.json')
  if (!projectEntry) throw new Error('This package is missing project.json.')
  if (manifestEntry) {
    try {
      const manifest = JSON.parse(await manifestEntry.blob.text()) as PackageManifest
      if (manifest.format !== PACKAGE_FORMAT) throw new Error('This file is not a KDCut project package.')
      if (manifest.formatVersion > PACKAGE_FORMAT_VERSION) {
        throw new Error('This project package was made by a newer version of KDCut.')
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('KDCut')) throw error
      throw new Error('This package manifest is damaged.')
    }
  }
  let snapshot: ProjectSnapshot
  try {
    snapshot = validateSnapshot(JSON.parse(await projectEntry.blob.text()))
  } catch {
    throw new Error('This project file is damaged or incomplete.')
  }
  const missing: string[] = []
  for (const asset of snapshot.assets) {
    const media = entries.find((entry) => entry.name.startsWith(`media/${asset.id}/`))
    if (!media) {
      missing.push(asset.name)
      continue
    }
    await saveMediaBlob({
      id: asset.id,
      blob: media.blob,
      name: asset.name,
      mimeType: asset.mimeType,
    })
  }
  return { snapshot, missing }
}

export async function writeProjectFolder(
  dir: FileSystemDirectoryHandle,
  snapshot: ProjectSnapshot,
): Promise<void> {
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
  }
  await writeFile(dir, 'manifest.json', new Blob([JSON.stringify(manifest, null, 2)]))
  await writeFile(dir, 'project.json', new Blob([JSON.stringify(snapshot, null, 2)]))
  const mediaDir = await dir.getDirectoryHandle('media', { create: true })
  for (const asset of snapshot.assets) {
    const stored = await loadMediaBlob(asset.id)
    if (!stored) continue
    const assetDir = await mediaDir.getDirectoryHandle(asset.id, { create: true })
    await writeFile(assetDir, asset.name.replace(/[\\/]/g, '_'), stored.blob)
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, blob: Blob): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true })
  const writable = await handle.createWritable()
  await writable.write(blob)
  await writable.close()
}

export async function readProjectFolder(dir: FileSystemDirectoryHandle): Promise<{ snapshot: ProjectSnapshot; missing: string[] }> {
  const projectFile = await (await dir.getFileHandle('project.json')).getFile()
  const snapshot = validateSnapshot(JSON.parse(await projectFile.text()))
  const missing: string[] = []
  let mediaDir: FileSystemDirectoryHandle | null = null
  try {
    mediaDir = await dir.getDirectoryHandle('media')
  } catch {
    mediaDir = null
  }
  for (const asset of snapshot.assets) {
    try {
      if (!mediaDir) throw new Error('missing')
      const assetDir = await mediaDir.getDirectoryHandle(asset.id)
      const file = await (await assetDir.getFileHandle(asset.name.replace(/[\\/]/g, '_'))).getFile()
      await saveMediaBlob({ id: asset.id, blob: file, name: asset.name, mimeType: asset.mimeType || file.type })
    } catch {
      missing.push(asset.name)
    }
  }
  return { snapshot, missing }
}

export function folderApiAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

const HANDLE_DB = 'kdcut-handles'

async function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(HANDLE_DB, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('handles')) {
        request.result.createObjectStore('handles')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open folder handles'))
  })
}

export async function saveDirectoryHandle(projectId: string, handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandleDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite')
    tx.objectStore('handles').put(handle, projectId)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not save the folder handle'))
  })
}

export async function loadDirectoryHandle(projectId: string): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await openHandleDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readonly')
    const request = tx.objectStore('handles').get(projectId)
    request.onsuccess = () => resolve(request.result as FileSystemDirectoryHandle | undefined)
    request.onerror = () => reject(request.error ?? new Error('Could not load the folder handle'))
  })
}

export async function ensureDirectoryPermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const opts = { mode: 'readwrite' as const }
  if ((await handle.queryPermission(opts)) === 'granted') return true
  return (await handle.requestPermission(opts)) === 'granted'
}
