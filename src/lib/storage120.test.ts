import { expect, it, vi } from 'vitest'
import { loadMediaBlob } from './idb'

it('closes on version change and ignores delayed close events from old handles', async () => {
  const get = () => {
    const read = { result: undefined, onsuccess: () => {} }
    queueMicrotask(() => read.onsuccess())
    return read
  }
  const open = vi.fn(() => {
    const result = {
      transaction: () => ({ objectStore: () => ({ get }) }),
      close: vi.fn(), onversionchange: () => {}, onclose: () => {},
    }
    const request = { result, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  })
  vi.stubGlobal('indexedDB', { open })
  try {
    await loadMediaBlob('a')
    const first = open.mock.results[0].value.result
    first.onversionchange()
    expect(first.close).toHaveBeenCalledOnce()
    await loadMediaBlob('b')
    expect(open).toHaveBeenCalledTimes(2)
    first.onclose()
    await loadMediaBlob('c')
    expect(open).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})
