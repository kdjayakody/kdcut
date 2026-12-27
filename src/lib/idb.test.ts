import { expect, it, vi } from 'vitest'
import { clearMediaBlobs, deleteMediaBlob, saveMediaBlob } from './idb'

it('rejects abort-only write failures even without a request error', async () => {
  const error = new Error('Quota exceeded')
  const transaction = () => {
    const tx = {
      error: transactionCount++ === 0 ? error : null,
      objectStore: () => ({ put: vi.fn(), delete: vi.fn(), clear: vi.fn() }),
      onabort: () => {},
    }
    queueMicrotask(() => tx.onabort())
    return tx
  }
  let transactionCount = 0
  vi.stubGlobal('indexedDB', {
    open() {
      const request = { result: { transaction }, onsuccess: () => {} }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
  try {
    const media = { id: 'one', name: 'one.png', mimeType: 'image/png', blob: new Blob() }
    await expect(saveMediaBlob(media)).rejects.toBe(error)
    await expect(deleteMediaBlob(media.id)).rejects.toThrow('Media transaction aborted')
    await expect(clearMediaBlobs()).rejects.toThrow('Media transaction aborted')
  } finally {
    vi.unstubAllGlobals()
  }
})
