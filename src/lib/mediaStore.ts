import {
  clearMediaBlobs as clearIdbMedia,
  deleteMediaBlob as deleteIdbMedia,
  listMediaBlobs as listIdbMedia,
  loadMediaBlob as loadIdbMedia,
  saveMediaBlob as saveIdbMedia,
  type StoredMedia,
} from './idb'
import {
  clearOpfsMedia,
  deleteOpfsMedia,
  listOpfsMediaIds,
  loadOpfsMedia,
  opfsAvailable,
  saveOpfsMedia,
} from './opfs'

export type { StoredMedia }

let migrated = false

export async function migrateIdbMediaToOpfs(): Promise<number> {
  if (migrated) return 0
  migrated = true
  if (!(await opfsAvailable())) return 0
  const records = await listIdbMedia().catch(() => [])
  let moved = 0
  for (const record of records) {
    const existing = await loadOpfsMedia(record.id)
    if (!existing) {
      const saved = await saveOpfsMedia(record)
      if (!saved) continue
    }
    await deleteIdbMedia(record.id).catch(() => undefined)
    moved += 1
  }
  return moved
}

export async function saveMediaBlob(record: StoredMedia): Promise<void> {
  if (await opfsAvailable()) {
    const saved = await saveOpfsMedia(record)
    if (saved) {
      await deleteIdbMedia(record.id).catch(() => undefined)
      return
    }
  }
  await saveIdbMedia(record)
}

export async function loadMediaBlob(id: string): Promise<StoredMedia | undefined> {
  const opfs = await loadOpfsMedia(id)
  if (opfs) return opfs
  return loadIdbMedia(id)
}

export async function deleteMediaBlob(id: string): Promise<void> {
  await deleteOpfsMedia(id)
  await deleteIdbMedia(id).catch(() => undefined)
}

export async function clearMediaBlobs(): Promise<void> {
  await clearOpfsMedia()
  await clearIdbMedia().catch(() => undefined)
}

export async function listStoredMedia(): Promise<StoredMedia[]> {
  const byId = new Map<string, StoredMedia>()
  for (const record of await listIdbMedia().catch(() => [])) {
    byId.set(record.id, record)
  }
  for (const id of await listOpfsMediaIds()) {
    const record = await loadOpfsMedia(id)
    if (record) byId.set(id, record)
  }
  return [...byId.values()]
}

export async function mediaStorageBytes(): Promise<number> {
  const records = await listStoredMedia()
  return records.reduce((sum, record) => sum + record.blob.size, 0)
}
