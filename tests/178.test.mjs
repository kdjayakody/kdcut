import assert from 'node:assert/strict'
import test from 'node:test'
import { readPreviewAudio, savePreviewAudio } from '../src/lib/previewAudio.ts'
test('preview defaults, reload and bounds', () => {
  const data = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => data.get(key), setItem: (key, value) => data.set(key, value),
  } })
  assert.deepEqual(readPreviewAudio(), { volume: 1, muted: false })
  for (const [volume, expected] of [[0.3, 0.3], [-1, 0], [2, 1]]) {
    savePreviewAudio({ volume, muted: true })
    assert.deepEqual(readPreviewAudio(), { volume: expected, muted: true })
  }
})
