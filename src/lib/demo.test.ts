import { afterEach, expect, it, vi } from 'vitest'
import { generateSampleVideoBlob } from './demo'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('loads the bundled sample video without waiting for a real-time recording', async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/webm' })
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    blob: async () => blob,
  })))

  const started = performance.now()
  const result = await generateSampleVideoBlob(5)
  expect(result).toBe(blob)
  expect(performance.now() - started).toBeLessThan(1000)
  expect(fetch).toHaveBeenCalledWith('/sample-demo.webm')
})
