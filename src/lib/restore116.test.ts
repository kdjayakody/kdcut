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

it('keeps project data but never renders a saved object as the name', () => {
  for (const projectName of [{ bad: true }, null, 42, ['title']]) {
    expect(restore({ projectName })).toEqual({ ...base, projectName: 'Untitled project' })
  }
  expect(restore({})).toEqual(base)
})
