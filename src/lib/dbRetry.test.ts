import { expect, it, vi } from 'vitest'
import { loadMediaBlob } from './idb'

it('retries a synchronous open failure and shares the retry', async () => {
  const error = new Error('Storage unavailable')
  const get = () => {
    const read = { result: undefined, onsuccess: () => {} }
    queueMicrotask(() => read.onsuccess())
    return read
  }
  const open = vi.fn(() => {
    const result = { transaction: () => ({ objectStore: () => ({ get }) }) }
    const request = { result, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  }).mockImplementationOnce(() => { throw error })
  vi.stubGlobal('indexedDB', { open })
  try {
    await expect(loadMediaBlob('a')).rejects.toBe(error)
    await expect(Promise.all([loadMediaBlob('b'), loadMediaBlob('c')]))
      .resolves.toEqual([undefined, undefined])
    expect(open).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})
