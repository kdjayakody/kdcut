import { deleteRecoveryRecord, listRecoveryRecords, putRecoveryRecord } from './idb'
import type { ProjectSnapshot } from '../types'

export const RECOVERY_LIMIT = 10
const SESSION_KEY = 'kdcut.session.active'

export interface RecoveryEntry {
  id: string
  savedAt: number
  snapshot: ProjectSnapshot
}

function isSnapshot(value: unknown): value is ProjectSnapshot {
  if (!value || typeof value !== 'object') return false
  const snapshot = value as ProjectSnapshot
  return snapshot.version === 1 && Array.isArray(snapshot.clips) && Array.isArray(snapshot.assets)
}

export function markSessionActive(): void {
  try {
    localStorage.setItem(SESSION_KEY, '1')
  } catch {
    // Ignore storage access errors.
  }
}

export function markSessionClean(): void {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // Ignore storage access errors.
  }
}

export function wasUncleanShutdown(): boolean {
  try {
    return localStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export async function listRecoveryEntries(): Promise<RecoveryEntry[]> {
  const records = await listRecoveryRecords()
  return records
    .filter((record) => isSnapshot(record.snapshot))
    .map((record) => ({ id: record.id, savedAt: record.savedAt, snapshot: record.snapshot as ProjectSnapshot }))
    .sort((a, b) => b.savedAt - a.savedAt)
}

let lastSavedAt = 0

export async function writeRecoverySnapshot(snapshot: ProjectSnapshot): Promise<boolean> {
  lastSavedAt = Math.max(Date.now(), lastSavedAt + 1)
  const entry: RecoveryEntry = {
    id: `recovery_${lastSavedAt}_${Math.random().toString(36).slice(2, 8)}`,
    savedAt: lastSavedAt,
    snapshot: {
      ...snapshot,
      assets: snapshot.assets.map((asset) => ({ ...asset })),
    },
  }
  try {
    await putRecoveryRecord(entry)
    const entries = await listRecoveryEntries()
    for (const stale of entries.slice(RECOVERY_LIMIT)) {
      await deleteRecoveryRecord(stale.id)
    }
    return true
  } catch {
    return false
  }
}

export function snapshotsShareMedia(a: ProjectSnapshot, b: ProjectSnapshot): boolean {
  const ids = new Set(a.assets.map((asset) => asset.id))
  return b.assets.every((asset) => ids.has(asset.id) || a.assets.length === 0)
}
