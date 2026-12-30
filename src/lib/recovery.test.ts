import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listRecoveryEntries,
  markSessionActive,
  markSessionClean,
  RECOVERY_LIMIT,
  wasUncleanShutdown,
  writeRecoverySnapshot,
} from './recovery'
import type { ProjectSnapshot } from '../types'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

const records = new Map<string, { id: string; savedAt: number; snapshot: unknown }>()

vi.mock('./idb', () => ({
  putRecoveryRecord: async (record: { id: string; savedAt: number; snapshot: unknown }) => {
    records.set(record.id, record)
  },
  listRecoveryRecords: async () => [...records.values()],
  deleteRecoveryRecord: async (id: string) => {
    records.delete(id)
  },
}))

const snapshot = (name: string): ProjectSnapshot => ({
  version: 1,
  projectName: name,
  width: 1280,
  height: 720,
  assets: [{ id: 'asset_1', name: 'clip.webm', kind: 'video', mimeType: 'video/webm', duration: 5, size: 10 }],
  clips: [],
  tracks: [],
})

describe('recovery journal', () => {
  beforeEach(() => {
    storage.clear()
    records.clear()
  })

  it('detects an unclean shutdown from the session flag', () => {
    expect(wasUncleanShutdown()).toBe(false)
    markSessionActive()
    expect(wasUncleanShutdown()).toBe(true)
    markSessionClean()
    expect(wasUncleanShutdown()).toBe(false)
  })

  it('keeps only the newest recovery snapshots and stores asset ids, not blobs', async () => {
    for (let i = 0; i < RECOVERY_LIMIT + 2; i += 1) {
      await writeRecoverySnapshot(snapshot(`Edit ${i}`))
    }
    const entries = await listRecoveryEntries()
    expect(entries).toHaveLength(RECOVERY_LIMIT)
    expect(entries[0].snapshot.projectName).toBe(`Edit ${RECOVERY_LIMIT + 1}`)
    expect(JSON.stringify(entries[0].snapshot)).not.toContain('blob:')
    expect(entries[0].snapshot.assets[0].id).toBe('asset_1')
  })

  it('returns false when the journal cannot be written', async () => {
    const idb = await import('./idb')
    vi.spyOn(idb, 'putRecoveryRecord').mockRejectedValueOnce(new Error('Quota exceeded'))
    await expect(writeRecoverySnapshot(snapshot('Full'))).resolves.toBe(false)
  })
})
