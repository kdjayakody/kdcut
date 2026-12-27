import { expect, it, vi } from 'vitest'
import { importMediaFile } from './media'
import * as db from './idb'

it('releases the probed file URL when storage rejects the import', async () => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('Image', class extends EventTarget {
    set src(_url: string) {
      queueMicrotask(() => this.dispatchEvent(new Event('load')))
    }
  })
  vi.spyOn(db, 'saveMediaBlob').mockRejectedValueOnce(new Error('Storage unavailable'))
  const create = vi.spyOn(URL, 'createObjectURL')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  try {
    await expect(importMediaFile(new File([], 'photo.png'))).rejects.toThrow('Storage unavailable')
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledWith(create.mock.results[0].value)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
