import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRACKS, useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'
import {
  loadProjectHistory,
  loadProjectSnapshot,
  saveProjectHistory,
  saveProjectSnapshot,
} from './persist'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

const clip = (overrides: Partial<TimelineClip> = {}): TimelineClip => ({
  id: 'clip_1',
  trackId: 'track_text',
  kind: 'text',
  name: 'Title',
  text: 'Title',
  start: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  volume: 1,
  opacity: 1,
  ...overrides,
})

describe('saved undo history', () => {
  beforeEach(() => {
    storage.clear()
    useProjectStore.setState({
      projectName: 'History test',
      assets: [],
      tracks: DEFAULT_TRACKS,
      clips: [clip({ assetId: undefined, kind: 'text', text: 'Title' })],
      clipboard: [],
      past: [],
      future: [],
      markers: [],
      selectedClipId: 'clip_1',
      selectedClipIds: ['clip_1'],
      selectedMarkerId: null,
      playhead: 1,
      playing: false,
      hydrated: true,
      statusMessage: null,
    })
  })

  it('saves history with the project and restores undo after reload', async () => {
    useProjectStore.getState().updateClip('clip_1', { start: 1.5 })
    expect(useProjectStore.getState().past).toHaveLength(1)
    expect(loadProjectHistory()?.past).toHaveLength(1)

    useProjectStore.setState({
      past: [],
      future: [],
      clips: [clip({ assetId: undefined, kind: 'text', text: 'Title' })],
      hydrated: false,
    })
    saveProjectSnapshot({
      version: 1,
      projectName: 'History test',
      width: 1280,
      height: 720,
      assets: [],
      clips: [clip({ assetId: undefined, kind: 'text', text: 'Title', start: 1.5 })],
      tracks: DEFAULT_TRACKS,
    })

    await useProjectStore.getState().hydrate()
    expect(useProjectStore.getState().past).toHaveLength(1)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips[0].start).toBe(0)
  })

  it('restores a split undo step after reload', async () => {
    useProjectStore.setState({ playhead: 2, selectedClipId: 'clip_1', selectedClipIds: ['clip_1'] })
    useProjectStore.getState().splitSelected()
    expect(useProjectStore.getState().clips).toHaveLength(2)
    const saved = loadProjectHistory()
    expect(saved?.past.some((entry) => !Array.isArray(entry) && 'fromId' in entry)).toBe(true)

    useProjectStore.setState({ past: [], future: [], hydrated: false })
    await useProjectStore.getState().hydrate()
    expect(useProjectStore.getState().past).toHaveLength(1)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips).toHaveLength(1)
    expect(useProjectStore.getState().clips[0].id).toBe('clip_1')
  })

  it('ignores corrupt history without blocking project restore', () => {
    saveProjectSnapshot({
      version: 1,
      projectName: 'History test',
      width: 1280,
      height: 720,
      assets: [],
      clips: [clip({ assetId: undefined, kind: 'text' })],
      tracks: DEFAULT_TRACKS,
    })
    storage.set('kdcut.project.history.v1', '{not json')
    expect(loadProjectSnapshot()?.projectName).toBe('History test')
    expect(loadProjectHistory()).toBeNull()
  })

  it('keeps a split undo entry even though the new clip id is not in the saved snapshot', () => {
    saveProjectHistory({
      version: 1,
      past: [{ clips: [clip()], fromId: 'clip_right', toId: 'clip_1' }],
      future: [],
    })
    expect(loadProjectHistory()?.past[0]).toEqual({
      clips: [clip()],
      fromId: 'clip_right',
      toId: 'clip_1',
    })
  })

  it('drops history clips whose assets are gone', () => {
    saveProjectHistory({
      version: 1,
      past: [[clip(), clip({ id: 'clip_missing', assetId: 'gone', kind: 'video', trackId: 'track_video' })]],
      future: [],
    })
    const history = loadProjectHistory([])
    expect(history?.past[0]).toEqual([clip()])
  })

  it('keeps autosave working when history storage is full', () => {
    const setItem = localStorage.setItem.bind(localStorage)
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === 'kdcut.project.history.v1') throw new Error('quota')
      setItem(key, value)
    })
    useProjectStore.getState().updateClip('clip_1', { start: 2 })
    expect(useProjectStore.getState().saveFailed).toBe(false)
    expect(loadProjectSnapshot()?.clips[0].start).toBe(2)
    vi.restoreAllMocks()
  })
})
