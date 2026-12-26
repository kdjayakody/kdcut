import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRACKS, useProjectStore } from './projectStore'
import { MIN_CLIP_DURATION, type MediaAsset, type TimelineClip } from '../types'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

function seedStore(assets: MediaAsset[], clips: TimelineClip[], playhead = 0) {
  useProjectStore.setState({
    projectName: 'Test',
    assets,
    tracks: DEFAULT_TRACKS,
    clips,
    selectedClipId: clips[0]?.id ?? null,
    playhead,
    playing: false,
    statusMessage: null,
  })
}

const sampleVideoAsset: MediaAsset = {
  id: 'asset_v1',
  name: 'clip.mp4',
  kind: 'video',
  mimeType: 'video/mp4',
  duration: 5,
  width: 1280,
  height: 720,
  objectUrl: 'blob:test-video',
  size: 1024,
}

const sampleVideoClip: TimelineClip = {
  id: 'clip_1',
  trackId: 'track_video',
  assetId: 'asset_v1',
  kind: 'video',
  name: 'clip.mp4',
  start: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  volume: 1,
  opacity: 1,
}

const sampleImageAsset: MediaAsset = {
  id: 'asset_i1',
  name: 'photo.png',
  kind: 'image',
  mimeType: 'image/png',
  duration: 5,
  width: 1280,
  height: 720,
  objectUrl: 'blob:test-image',
  size: 512,
}

const sampleImageClip: TimelineClip = {
  id: 'clip_img',
  trackId: 'track_video',
  assetId: 'asset_i1',
  kind: 'image',
  name: 'photo.png',
  start: 0,
  duration: 5,
  trimIn: 0,
  trimOut: 5,
  volume: 1,
  opacity: 1,
}

describe('projectStore', () => {
  beforeEach(() => {
    seedStore([], [])
  })

  it('constrains video/audio trimOut to source duration and guards against invalid values', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip])

    useProjectStore.getState().updateClip('clip_1', {
      start: -5,
      trimOut: 20,
      volume: 2,
      opacity: -1,
    })

    const updated = useProjectStore.getState().clips[0]
    expect(updated.start).toBe(0)
    expect(updated.trimOut).toBe(5)
    expect(updated.duration).toBeCloseTo(updated.trimOut - updated.trimIn, 5)
    expect(updated.volume).toBe(1)
    expect(updated.opacity).toBe(0)

    useProjectStore.getState().updateClip('clip_1', {
      start: Number.NaN,
      trimIn: Number.NaN,
      trimOut: Number.NaN,
    })

    const afterNaN = useProjectStore.getState().clips[0]
    expect(afterNaN.start).toBe(0)
    expect(afterNaN.trimIn).toBe(0)
    expect(afterNaN.trimOut).toBe(5)
    expect(afterNaN.duration).toBeCloseTo(afterNaN.trimOut - afterNaN.trimIn, 5)
  })

  it('clamps trimIn past EOF while preserving minimum clip duration', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip])

    useProjectStore.getState().updateClip('clip_1', { trimIn: 20 })

    const updated = useProjectStore.getState().clips[0]
    expect(updated.trimIn).toBeCloseTo(5 - MIN_CLIP_DURATION, 5)
    expect(updated.trimOut).toBe(5)
    expect(updated.duration).toBeCloseTo(updated.trimOut - updated.trimIn, 5)
    expect(updated.duration).toBeCloseTo(MIN_CLIP_DURATION, 5)
  })

  it('keeps still images and text overlays extendable beyond initial duration', () => {
    seedStore([sampleImageAsset], [sampleImageClip])

    useProjectStore.getState().updateClip('clip_img', { trimOut: 25 })
    const imgClip = useProjectStore.getState().clips[0]
    expect(imgClip.trimOut).toBe(25)
    expect(imgClip.duration).toBe(25)

    useProjectStore.getState().addTextOverlay()
    const textClip = useProjectStore.getState().clips.find((c) => c.kind === 'text')!
    useProjectStore.getState().updateClip(textClip.id, { duration: 15 })
    const updatedText = useProjectStore.getState().clips.find((c) => c.id === textClip.id)!
    expect(updatedText.duration).toBe(15)
    expect(updatedText.trimOut).toBe(15)
  })

  it('splits the selected clip at the playhead', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip], 2)

    useProjectStore.getState().splitSelected()

    const { clips, selectedClipId } = useProjectStore.getState()
    expect(clips).toHaveLength(2)
    expect(clips[0]).toMatchObject({ start: 0, duration: 2, trimIn: 0, trimOut: 2 })
    expect(clips[1]).toMatchObject({ start: 2, duration: 3, trimIn: 2, trimOut: 5 })
    expect(selectedClipId).toBe(clips[1].id)
  })

  it('clamps playhead when deleting the selected clip shrinks the timeline', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip], 4)

    useProjectStore.getState().deleteSelected()

    const state = useProjectStore.getState()
    expect(state.clips).toHaveLength(0)
    expect(state.selectedClipId).toBeNull()
    expect(state.playhead).toBe(1)
  })

  it('offsets a new text overlay vertically when overlapping an existing one', () => {
    useProjectStore.getState().addTextOverlay()
    useProjectStore.getState().addTextOverlay()

    const textClips = useProjectStore.getState().clips
    expect(textClips).toHaveLength(2)
    expect(textClips[0].y).toBe(0.82)
    expect(textClips[1].y).toBe(0.18)
  })
})

it('preserves redo after a clamped edit changes nothing', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  const editor = useProjectStore.getState()
  editor.updateClip(sampleVideoClip.id, { start: 2 })
  editor.undo()
  editor.updateClip(sampleVideoClip.id, { start: -1 })
  editor.redo()
  expect(useProjectStore.getState().clips[0].start).toBe(2)
})

it('recovers audible volume from zero and preserves nonzero levels', () => {
  const editor = useProjectStore.getState()
  editor.setVolume(0)
  expect(useProjectStore.getState().muted).toBe(true)
  editor.toggleMute()
  expect(useProjectStore.getState()).toMatchObject({ muted: false, volume: 0.5 })
  editor.setVolume(0.3)
  editor.toggleMute()
  editor.toggleMute()
  expect(useProjectStore.getState().volume).toBe(0.3)
})
