import { expect, it, vi } from 'vitest'
import { loadProjectSnapshot } from './persist'

it('repairs unsafe starts without losing adjacent clips', () => {
  const clips = [null, '1.5', -2, 'Infinity', {}, 2.25, undefined].map((start, i) => ({
    id: String(i), start,
  }))
  const data = JSON.stringify({ version: 1, assets: [], tracks: [], clips })
  vi.stubGlobal('localStorage', { getItem: () => data })
  try {
    expect(loadProjectSnapshot()?.clips.map(clip => clip.start)).toEqual([0, 1.5, 0, 0, 0, 2.25, 0])
  } finally {
    vi.unstubAllGlobals()
  }
})
