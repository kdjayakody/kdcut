import { expect, it, vi } from 'vitest'
import { loadProjectSnapshot } from './persist'

const base = { version: 1, assets: [], clips: [], tracks: [], width: 1080, height: 1920, projectName: 'Film' }

function restore(fields: object) {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ ...base, ...fields }) })
  try {
    return loadProjectSnapshot()
  } finally {
    vi.unstubAllGlobals()
  }
}

it('recovers both dimensions together and preserves valid portrait projects', () => {
  for (const fields of [{ width: 0 }, { height: -1 }, { width: null }, { height: 0.5 }]) {
    expect(restore(fields)).toEqual({ ...base, width: 1280, height: 720 })
  }
  expect(restore({})).toEqual(base)
})
