const DB_NAME = 'kdcut'
const DB_VERSION = 2
const MEDIA_STORE = 'media'
export const RECOVERY_STORE = 'recovery'

export interface StoredMedia {
  id: string
  blob: Blob
  name: string
  mimeType: string
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(MEDIA_STORE)) {
          db.createObjectStore(MEDIA_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(RECOVERY_STORE)) {
          db.createObjectStore(RECOVERY_STORE, { keyPath: 'id' })
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          if (dbPromise === opening) dbPromise = null
          db.close()
        }
        db.onclose = () => {
          if (dbPromise !== opening) return
          dbPromise = null
        }
        resolve(db)
      }
      request.onerror = () => {
        reject(request.error ?? new Error('Failed to open IndexedDB'))
      }
    })
    dbPromise = opening
    void opening.catch(() => {
      if (dbPromise === opening) dbPromise = null
    })
  }
  return dbPromise
}

export async function saveMediaBlob(record: StoredMedia): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite')
    tx.objectStore(MEDIA_STORE).put(record)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Media transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save media'))
  })
}

export async function loadMediaBlob(id: string): Promise<StoredMedia | undefined> {
  const db = await openDb()
  return new Promise<StoredMedia | undefined>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readonly')
    const request = tx.objectStore(MEDIA_STORE).get(id)
    request.onsuccess = () => resolve(request.result as StoredMedia | undefined)
    request.onerror = () => reject(request.error ?? new Error('Failed to load media'))
  })
}

export async function deleteMediaBlob(id: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite')
    tx.objectStore(MEDIA_STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Media transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete media'))
  })
}

export async function putRecoveryRecord(record: { id: string; savedAt: number; snapshot: unknown }): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(RECOVERY_STORE, 'readwrite')
    tx.objectStore(RECOVERY_STORE).put(record)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Recovery transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save recovery snapshot'))
  })
}

export async function listRecoveryRecords(): Promise<Array<{ id: string; savedAt: number; snapshot: unknown }>> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECOVERY_STORE, 'readonly')
    const request = tx.objectStore(RECOVERY_STORE).getAll()
    request.onsuccess = () => resolve((request.result as Array<{ id: string; savedAt: number; snapshot: unknown }>) ?? [])
    request.onerror = () => reject(request.error ?? new Error('Failed to list recovery snapshots'))
  })
}

export async function deleteRecoveryRecord(id: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(RECOVERY_STORE, 'readwrite')
    tx.objectStore(RECOVERY_STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Recovery transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete recovery snapshot'))
  })
}

export async function listMediaBlobs(): Promise<StoredMedia[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readonly')
    const request = tx.objectStore(MEDIA_STORE).getAll()
    request.onsuccess = () => resolve((request.result as StoredMedia[]) ?? [])
    request.onerror = () => reject(request.error ?? new Error('Failed to list media'))
  })
}

export async function clearMediaBlobs(): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite')
    tx.objectStore(MEDIA_STORE).clear()
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Media transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear media'))
  })
}
