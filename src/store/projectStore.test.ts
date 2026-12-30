import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as demo from '../lib/demo'
import * as idb from '../lib/idb'
import * as media from '../lib/media'
import { loadProjectSnapshot, saveProjectSnapshot } from '../lib/persist'
import * as wav from '../lib/wav'
import { DEFAULT_TRACKS, selectInspectorClip, useProjectStore } from './projectStore'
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
    clipboard: [],
    past: [],
    future: [],
    markers: [],
    selectedClipId: clips[0]?.id ?? null,
    selectedClipIds: clips[0] ? [clips[0].id] : [],
    selectedMarkerId: null,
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

  it.each([
    [1080, 1080],
    [1080, 1920],
  ])('restores and saves the sample aspect after a %dx%d project', async (width, height) => {
    const audioBlob = new Blob([], { type: 'audio/wav' })
    const videoBlob = new Blob([], { type: 'video/webm' })
    const generateVideo = vi.spyOn(demo, 'generateSampleVideoBlob').mockResolvedValue(videoBlob)
    const generateAudio = vi.spyOn(wav, 'generateToneWav').mockReturnValue(audioBlob)
    const clearMedia = vi.spyOn(idb, 'clearMediaBlobs').mockResolvedValue()
    const importMedia = vi.spyOn(media, 'importMediaBlob')
      .mockResolvedValueOnce({ ...sampleVideoAsset, id: 'sample-audio', kind: 'audio' })
      .mockResolvedValueOnce(sampleVideoAsset)
    try {
      useProjectStore.getState().setCanvasSize(width, height)
      await useProjectStore.getState().loadSampleProject()

      expect(useProjectStore.getState()).toMatchObject({
        projectName: 'Sample project',
        width: 1280,
        height: 720,
      })
      expect(loadProjectSnapshot()).toMatchObject({ width: 1280, height: 720 })
    } finally {
      generateVideo.mockRestore()
      generateAudio.mockRestore()
      clearMedia.mockRestore()
      importMedia.mockRestore()
    }
  })

  it('labels every selected clip and undoes it as one step', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip, { ...sampleVideoClip, id: 'clip_2' }])
    useProjectStore.setState({ selectedClipId: 'clip_1', selectedClipIds: ['clip_1', 'clip_2'] })

    useProjectStore.getState().setClipLabelColor('#b91c1c')

    expect(useProjectStore.getState().clips.map((clip) => clip.labelColor)).toEqual([
      '#b91c1c',
      '#b91c1c',
    ])
    expect(useProjectStore.getState().past).toHaveLength(1)

    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips.map((clip) => clip.labelColor)).toEqual([
      undefined,
      undefined,
    ])

    useProjectStore.getState().setClipLabelColor('#15803d')
    useProjectStore.getState().setClipLabelColor(null)
    expect(useProjectStore.getState().clips[0].labelColor).toBeUndefined()
    expect('labelColor' in useProjectStore.getState().clips[0]).toBe(false)
  })

  it('does nothing when no clip is selected', () => {
    seedStore([sampleVideoAsset], [sampleVideoClip])
    useProjectStore.setState({ selectedClipId: null, selectedClipIds: [] })

    useProjectStore.getState().setClipLabelColor('#1d4ed8')

    expect(useProjectStore.getState().clips[0].labelColor).toBeUndefined()
    expect(useProjectStore.getState().past).toHaveLength(0)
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
    expect(updated.volume).toBe(2)
    expect(updated.opacity).toBe(0)

    useProjectStore.getState().updateClip('clip_1', { volume: 9 })
    expect(useProjectStore.getState().clips[0].volume).toBe(4)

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

it('places simultaneous titles separately and reuses a slot at the end', () => {
  seedStore([], [])
  const { addTextOverlay, setPlayhead } = useProjectStore.getState()
  addTextOverlay()
  addTextOverlay()
  addTextOverlay()
  expect(useProjectStore.getState().clips.map((clip) => clip.y)).toEqual([0.82, 0.18, 0.5])
  setPlayhead(3)
  addTextOverlay()
  expect(useProjectStore.getState().clips.at(-1)?.y).toBe(0.82)
})

it('avoids a manually positioned title near the top', () => {
  seedStore([], [])
  const { addTextOverlay, updateClip } = useProjectStore.getState()
  addTextOverlay()
  updateClip(useProjectStore.getState().clips[0].id, { y: 0.19 })
  addTextOverlay()
  expect(useProjectStore.getState().clips.map((clip) => clip.y)).toEqual([0.19, 0.82])
})

it('steps at 30 fps without accumulating millisecond drift', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  useProjectStore.setState({ playing: true, playbackRate: 2 })
  const { stepFrame } = useProjectStore.getState()
  for (let i = 0; i < 60; i++) stepFrame(1)
  expect(useProjectStore.getState().playhead).toBeCloseTo(2, 10)
  expect(useProjectStore.getState()).toMatchObject({ playing: false, playbackRate: 1 })
  for (let i = 0; i < 30; i++) stepFrame(-1)
  expect(useProjectStore.getState().playhead).toBeCloseTo(1, 10)
  stepFrame(-100)
  expect(useProjectStore.getState().playhead).toBe(0)
  stepFrame(300)
  expect(useProjectStore.getState().playhead).toBe(useProjectStore.getState().duration())
})

it('keeps the out point when editing only the in point of a split clip', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip], 1)
  const { splitSelected, updateClip, undo } = useProjectStore.getState()
  splitSelected()
  updateClip('clip_1', { trimIn: 2 })
  const left = useProjectStore.getState().clips[0]
  expect(left.trimOut).toBe(1)
  expect(left.trimIn).toBeCloseTo(1 - MIN_CLIP_DURATION)
  undo()
  expect(useProjectStore.getState().clips[0]).toMatchObject({ trimIn: 0, trimOut: 1 })
  updateClip('clip_1', { trimIn: 2, trimOut: 3 })
  expect(useProjectStore.getState().clips[0]).toMatchObject({ trimIn: 2, trimOut: 3 })
})

it('solos and mutes tracks and restores them with undo', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  useProjectStore.getState().toggleTrackSolo('track_video')
  expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_video')?.solo).toBe(true)
  useProjectStore.getState().toggleTrackMute('track_audio')
  expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_audio')?.muted).toBe(true)
  useProjectStore.getState().undo()
  expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_audio')?.muted).toBeFalsy()
  useProjectStore.getState().undo()
  expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_video')?.solo).toBeFalsy()
  useProjectStore.getState().toggleTrackSolo('track_audio', true)
  expect(useProjectStore.getState().tracks.filter((track) => track.solo).map((track) => track.id)).toEqual(['track_audio'])
})

it('keeps channel mapping through split, paste, and undo', () => {
  seedStore([sampleVideoAsset], [{ ...sampleVideoClip, channels: 'left' }], 2)
  useProjectStore.getState().splitSelected()
  expect(useProjectStore.getState().clips.every((clip) => clip.channels === 'left')).toBe(true)
  useProjectStore.getState().copySelected()
  useProjectStore.getState().pasteClipboard()
  expect(useProjectStore.getState().clips.filter((clip) => clip.channels === 'left').length).toBeGreaterThan(1)
  useProjectStore.getState().undo()
  useProjectStore.getState().updateClip('clip_1', { channels: 'swap' })
  expect(useProjectStore.getState().clips.find((clip) => clip.id === 'clip_1')?.channels).toBe('swap')
  useProjectStore.getState().undo()
  expect(useProjectStore.getState().clips.find((clip) => clip.id === 'clip_1')?.channels).toBe('left')
})

it('keeps preview rate when starting playback and ignores unknown rates', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  useProjectStore.getState().setPreviewRate(1.5)
  expect(useProjectStore.getState().previewRate).toBe(1.5)
  useProjectStore.getState().togglePlay()
  expect(useProjectStore.getState()).toMatchObject({ playing: true, playbackRate: 1.5, previewRate: 1.5 })
  useProjectStore.getState().togglePlay()
  expect(useProjectStore.getState().playing).toBe(false)
  useProjectStore.getState().setPreviewRate(3)
  expect(useProjectStore.getState().previewRate).toBe(1.5)
})

it('toggles loop playback without changing the timeline', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  expect(useProjectStore.getState().loopPlayback).toBe(false)
  useProjectStore.getState().toggleLoop()
  expect(useProjectStore.getState().loopPlayback).toBe(true)
  useProjectStore.getState().toggleLoop()
  expect(useProjectStore.getState().loopPlayback).toBe(false)
})

it('wraps playback only at the endpoints, not at adjacent scrub steps', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip], 4.99)
  const { togglePlay, shuttleForward, shuttleBackward, setPlayhead } = useProjectStore.getState()
  togglePlay()
  expect(useProjectStore.getState().playhead).toBe(4.99)
  shuttleForward()
  expect(useProjectStore.getState().playhead).toBe(4.99)
  setPlayhead(5)
  shuttleForward()
  expect(useProjectStore.getState().playhead).toBe(0)
  shuttleBackward()
  expect(useProjectStore.getState().playhead).toBe(5)
  setPlayhead(0.01)
  shuttleBackward()
  expect(useProjectStore.getState().playhead).toBe(0.01)
})

it('saves manual zoom without adding undo history and restores it', async () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  const before = useProjectStore.getState().past.length
  useProjectStore.getState().setZoomMode('manual')
  useProjectStore.getState().setPxPerSecond(160, 20)
  expect(useProjectStore.getState().past).toHaveLength(before)
  expect(loadProjectSnapshot()).toMatchObject({ pxPerSecond: 160, zoomMode: 'manual' })

  const saved = loadProjectSnapshot()
  expect(saved?.pxPerSecond).toBe(160)
  expect(saved?.zoomMode).toBe('manual')
})

it('loads older projects without zoom fields', () => {
  saveProjectSnapshot({
    version: 1,
    projectName: 'Old',
    width: 1280,
    height: 720,
    assets: [],
    clips: [],
    tracks: DEFAULT_TRACKS,
  })
  const saved = loadProjectSnapshot()
  expect(saved?.pxPerSecond).toBeUndefined()
  expect(saved?.zoomMode).toBeUndefined()
})

it('allows long timeline fit scales and respects both zoom bounds', () => {
  const { setPxPerSecond } = useProjectStore.getState()
  const minimum = 200 / 125
  setPxPerSecond(1100 / 125, minimum)
  expect(useProjectStore.getState().pxPerSecond).toBe(8.8)
  setPxPerSecond(0, minimum)
  expect(useProjectStore.getState().pxPerSecond).toBe(minimum)
  setPxPerSecond(900, minimum)
  expect(useProjectStore.getState().pxPerSecond).toBe(720)
  setPxPerSecond(80)
})

it('selects the restored clip unless another selection survives', () => {
  seedStore([sampleVideoAsset, sampleImageAsset], [sampleVideoClip, sampleImageClip])
  const { deleteSelected, undo, redo, selectClip } = useProjectStore.getState()
  deleteSelected()
  undo()
  expect(useProjectStore.getState().selectedClipId).toBe(sampleVideoClip.id)
  redo()
  expect(useProjectStore.getState().selectedClipId).toBeNull()
  selectClip(sampleImageClip.id)
  undo()
  expect(useProjectStore.getState().selectedClipId).toBe(sampleImageClip.id)
})

it('renders keyboard-accessible clip buttons with timing and selection', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { Timeline } = await import('../components/Timeline')
  const initial = useProjectStore.getInitialState()
  const original = { ...initial }
  Object.assign(initial, {

    clips: [sampleVideoClip, { ...sampleVideoClip, id: 'second', start: 5 }],
    selectedClipId: 'second',
  })
  try {
    const html = renderToStaticMarkup(createElement(Timeline))
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="clip.mp4, video at 0.000 s"/)
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="clip.mp4, video at 5.000 s"/)
  } finally {
    Object.assign(initial, original)
  }
})

it('allows deletion only from a selected clip button', async () => {
  const { canDeleteFromButton } = await import('../lib/shortcuts')
  const clip = { contains: (name: string) => name === 'clip' }
  expect(canDeleteFromButton({ classList: clip, ariaPressed: 'true' })).toBe(true)
  expect(canDeleteFromButton({ classList: clip, ariaPressed: 'false' })).toBe(false)
  expect(canDeleteFromButton({ classList: { contains: () => false }, ariaPressed: 'true' })).toBe(false)
})

it('says that an import also added the files to the timeline', async () => {
  seedStore([], [])
  const imported = vi.spyOn(media, 'importMediaFile').mockResolvedValue(sampleImageAsset)
  try {
    await useProjectStore.getState().importFiles([new File(['test'], 'photo.png', { type: 'image/png' })])
    const state = useProjectStore.getState()
    expect(state.statusMessage).toBe('Imported 1 file and added it to the timeline')
    expect(state.clips).toHaveLength(1)
    expect(state.clips[0].assetId).toBe('asset_i1')
    expect(state.selectedClipIds).toEqual([state.clips[0].id])
  } finally {
    imported.mockRestore()
  }
})

it('rejects dropped files without disturbing a busy operation', async () => {
  const { setBusyLabel, importFiles } = useProjectStore.getState()
  setBusyLabel('Exporting')
  try {
    const before = useProjectStore.getState()
    await importFiles([new File(['test'], 'test.png', { type: 'image/png' })])
    expect(useProjectStore.getState()).toBe(before)
  } finally {
    setBusyLabel(null)
  }
})

it('keeps edits and clears the autosave warning after a successful retry', () => {
  seedStore([], [])
  const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
    throw new Error('Quota exceeded')
  })
  try {
    useProjectStore.getState().addTextOverlay()
    expect(useProjectStore.getState().saveFailed).toBe(true)
    expect(useProjectStore.getState().clips).toHaveLength(1)
    useProjectStore.getState().persist()
    expect(useProjectStore.getState().saveFailed).toBe(false)
  } finally {
    write.mockRestore()
  }
})

it('finishes startup without overwriting malformed project collections', async () => {
  const key = 'kdcut.project.v1'
  for (const field of ['assets', 'clips', 'tracks']) {
    for (const value of [undefined, {}, [null]]) {
      const raw = JSON.stringify({ version: 1, assets: [], clips: [], tracks: [], [field]: value })
      localStorage.setItem(key, raw)
      useProjectStore.setState({ hydrated: false })
      await useProjectStore.getState().hydrate()
      expect(useProjectStore.getState().hydrated).toBe(true)
      expect(localStorage.getItem(key)).toBe(raw)
    }
  }
  localStorage.removeItem(key)
})

it('supports multi-select, group move/delete in one undo step, and copy/paste/duplicate preserving settings', () => {
  const clipA: TimelineClip = {
    ...sampleVideoClip,
    id: 'clip_a',
    start: 1,
    duration: 2,
    trimIn: 1,
    trimOut: 3,
    volume: 0.4,
    opacity: 0.75,
  }
  const clipB: TimelineClip = {
    id: 'clip_b',
    trackId: 'track_text',
    kind: 'text',
    name: 'Title',
    start: 2,
    duration: 3,
    trimIn: 0,
    trimOut: 3,
    volume: 1,
    opacity: 0.6,
    text: 'Hello',
    fontSize: 44,
    color: '#ff6b4a',
    x: 0.3,
    y: 0.4,
  }
  seedStore([sampleVideoAsset], [clipA, clipB], 10)

  // Toggle multi-select
  useProjectStore.getState().selectClip('clip_a', 'replace')
  useProjectStore.getState().selectClip('clip_b', 'toggle')
  expect(useProjectStore.getState().selectedClipIds).toEqual(['clip_a', 'clip_b'])

  // Copy & paste at playhead (10)
  useProjectStore.getState().copySelected()
  useProjectStore.getState().pasteClipboard()
  let state = useProjectStore.getState()
  expect(state.clips).toHaveLength(4)
  const pastedA = state.clips[2]
  const pastedB = state.clips[3]
  expect(pastedA).toMatchObject({ start: 10, trimIn: 1, trimOut: 3, volume: 0.4, opacity: 0.75 })
  expect(pastedB).toMatchObject({ start: 11, text: 'Hello', fontSize: 44, color: '#ff6b4a', x: 0.3, y: 0.4, opacity: 0.6 })

  // Duplicate selected pasted clips (placed right after maxEnd = 14)
  useProjectStore.getState().duplicateSelected()
  state = useProjectStore.getState()
  expect(state.clips).toHaveLength(6)
  expect(state.clips[4].start).toBe(14)
  expect(state.clips[5].start).toBe(15)

  // Undo duplicate in one step
  useProjectStore.getState().undo()
  expect(useProjectStore.getState().clips).toHaveLength(4)

  // Delete multiple selected clips in one undo step
  useProjectStore.getState().selectClips(['clip_a', 'clip_b'])
  useProjectStore.getState().deleteSelected()
  expect(useProjectStore.getState().clips).toHaveLength(2)
  useProjectStore.getState().undo()
  expect(useProjectStore.getState().clips).toHaveLength(4)
})

it('adds, renames, moves, snaps to, jumps between, deletes, and persists timeline markers', async () => {
  seedStore([], [{ ...sampleVideoClip, kind: 'text', assetId: undefined }], 2.5)

  useProjectStore.getState().addMarker()
  useProjectStore.getState().addMarker(4.2)

  let state = useProjectStore.getState()
  expect(state.markers).toHaveLength(2)
  expect(state.markers[0].time).toBe(2.5)
  expect(state.markers[1].time).toBe(4.2)

  const firstId = state.markers[0].id
  useProjectStore.getState().updateMarker(firstId, { label: 'Beat drop', color: '#5eead4' })
  useProjectStore.getState().moveMarker(firstId, 1.5)
  useProjectStore.getState().persist()

  state = useProjectStore.getState()
  expect(state.markers[0]).toMatchObject({ label: 'Beat drop', color: '#5eead4', time: 1.5 })

  // Snaps clip move near marker (within 8px at 80px/s = 0.1s)
  useProjectStore.getState().moveClip('clip_1', 1.46)
  expect(useProjectStore.getState().clips[0].start).toBe(1.5)

  // Jumps to next and previous markers
  useProjectStore.getState().setPlayhead(0)
  useProjectStore.getState().jumpToNextMarker()
  expect(useProjectStore.getState().playhead).toBe(1.5)
  useProjectStore.getState().jumpToNextMarker()
  expect(useProjectStore.getState().playhead).toBe(4.2)
  useProjectStore.getState().jumpToPrevMarker()
  expect(useProjectStore.getState().playhead).toBe(1.5)

  // Persists and restores markers across hydrate
  useProjectStore.setState({ assets: [], hydrated: false, markers: [] })
  await useProjectStore.getState().hydrate()
  expect(useProjectStore.getState().markers).toHaveLength(2)
  expect(useProjectStore.getState().markers[0]).toMatchObject({ label: 'Beat drop', time: 1.5 })

  // Deletes marker
  useProjectStore.getState().deleteMarker(firstId)
  expect(useProjectStore.getState().markers).toHaveLength(1)
})

it('undoes and redoes canvas sizes without recording the active preset', () => {
  seedStore([], [])
  useProjectStore.setState({ width: 1280, height: 720 })
  const { setCanvasSize, undo, redo } = useProjectStore.getState()
  setCanvasSize(720, 1280)
  setCanvasSize(720, 1280)
  expect(useProjectStore.getState().past).toHaveLength(1)
  undo()
  expect(useProjectStore.getState()).toMatchObject({ width: 1280, height: 720 })
  setCanvasSize(1280, 720)
  redo()
  expect(useProjectStore.getState()).toMatchObject({ width: 720, height: 1280 })
  undo()
  setCanvasSize(720, 720)
  expect(useProjectStore.getState().future).toEqual([])
})

it('interleaves marker sessions, clip edits and marker movement in history', () => {
  seedStore([], [])
  const read = useProjectStore.getState
  const { addMarker, updateMarker, moveMarker, deleteMarker, undo, redo, addTextOverlay } = read()
  addMarker(0)
  const first = read().markers[0]
  const session = Symbol()
  updateMarker(first.id, { label: 'C' }, session)
  updateMarker(first.id, { label: 'Cue' }, session)
  addTextOverlay()
  updateMarker(first.id, { color: '#123456' })
  updateMarker(first.id, { time: 1 })
  moveMarker(first.id, 2)
  deleteMarker(first.id)
  undo()
  expect(read().markers[0]).toMatchObject({ time: 2, label: 'Cue', color: '#123456' })
  undo()
  expect(read().markers[0].time).toBe(1)
  undo()
  expect(read().markers[0].time).toBe(0)
  undo()
  expect(read().markers[0].color).toBe(first.color)
  expect(read().clips).toHaveLength(1)
  undo()
  expect(read().clips).toHaveLength(0)
  undo()
  expect(read().markers).toEqual([first])
  undo()
  expect(read().markers).toEqual([])
  for (let step = 0; step < 6; step++) redo()
  expect(read().markers[0]).toMatchObject({ time: 2, label: 'Cue', color: '#123456' })
  redo()
  expect(read().markers).toEqual([])
})

it('tracks the selected split half across undo and redo without stealing another selection', () => {
  seedStore([sampleVideoAsset, sampleImageAsset], [sampleVideoClip, sampleImageClip], 1)
  const read = useProjectStore.getState
  const { splitSelected, undo, redo, selectClip } = read()
  splitSelected()
  const right = read().clips[1].id
  const expectSelected = (id: string) => {
    expect(read()).toMatchObject({ selectedClipId: id, selectedClipIds: [id] })
  }
  for (let cycle = 0; cycle < 2; cycle++) {
    undo()
    expectSelected(sampleVideoClip.id)
    redo()
    expectSelected(right)
  }
  selectClip(sampleImageClip.id)
  undo()
  expectSelected(sampleImageClip.id)
  redo()
  expectSelected(sampleImageClip.id)
})

it('keeps the Inspector inside the range after Ctrl-clicks and stale primary IDs', () => {
  const title: TimelineClip = { ...sampleVideoClip, id: 'title', kind: 'text', start: 0.4 }
  const audio: TimelineClip = { ...sampleVideoClip, id: 'audio', kind: 'audio' }
  seedStore([], [sampleVideoClip, title, audio])
  const read = useProjectStore.getState
  const { selectClip } = read()
  selectClip(title.id, 'range')
  selectClip(audio.id, 'toggle')
  expect(selectInspectorClip(read())?.id).toBe(title.id)
  selectClip(title.id, 'toggle')
  expect(read().selectedClipId).toBe(sampleVideoClip.id)
  expect(selectInspectorClip(read())?.id).toBe(sampleVideoClip.id)
  useProjectStore.setState({ selectedClipId: title.id })
  expect(selectInspectorClip(read())?.id).toBe(sampleVideoClip.id)
  selectClip(sampleVideoClip.id, 'toggle')
  expect(read().selectedClipId).toBeNull()
  expect(selectInspectorClip(read())).toBeUndefined()
})

it('keeps markers reachable after the timeline gets shorter', () => {
  seedStore([sampleVideoAsset], [{ ...sampleVideoClip, duration: 5, trimOut: 5 }])
  const read = useProjectStore.getState
  read().setPlayhead(5)
  read().addMarker(5)
  const marker = read().markers[0]
  expect(marker.time).toBe(5)
  read().trimClip(sampleVideoClip.id, 'end', 3)
  expect(read().duration()).toBe(3)
  expect(read().markers[0].time).toBe(5)
  expect(read().seekLimit()).toBe(5)
  read().setPlayhead(0)
  read().jumpToNextMarker()
  expect(read().playhead).toBe(5)
  expect(read().selectedMarkerId).toBe(marker.id)
  read().jumpToEditPoint(1)
  expect(read().playhead).toBe(5)
})

it('groups consecutive Inspector edits of the same field into one undo step', () => {
  seedStore([sampleVideoAsset], [sampleVideoClip])
  const read = useProjectStore.getState
  const session = Symbol()
  read().updateClip(sampleVideoClip.id, { start: 0.1 }, session)
  read().updateClip(sampleVideoClip.id, { start: 0.4 }, session)
  read().updateClip(sampleVideoClip.id, { start: 1.2 }, session)
  expect(read().past).toHaveLength(1)
  expect(read().clips[0].start).toBe(1.2)
  read().undo()
  expect(read().clips[0].start).toBe(0)

  const fadeSession = Symbol()
  read().updateClip(sampleVideoClip.id, { fadeIn: 0.2 }, fadeSession)
  read().updateClip(sampleVideoClip.id, { fadeIn: 0.8 }, fadeSession)
  expect(read().past).toHaveLength(1)
  read().addTextOverlay()
  expect(read().past.length).toBeGreaterThan(1)
  read().undo()
  expect(read().clips).toHaveLength(1)
  read().undo()
  expect(read().clips[0].fadeIn ?? 0).toBe(0)
})

describe('timeline keyboard jumps', () => {
  const firstMarker = { id: 'm1', time: 1, label: 'First', color: '#5eead4' }
  const lastMarker = { id: 'm2', time: 4, label: 'Last', color: '#5eead4' }

  beforeEach(() => {
    seedStore(
      [sampleVideoAsset, sampleImageAsset],
      [sampleVideoClip, { ...sampleImageClip, start: 5 }],
      2,
    )
    useProjectStore.setState({ markers: [firstMarker, lastMarker], playing: true, playbackRate: 2 })
  })

  it.each([
    ['previous cut or marker', (state: ReturnType<typeof useProjectStore.getState>) => state.jumpToEditPoint(-1), 1],
    ['next cut or marker', (state: ReturnType<typeof useProjectStore.getState>) => state.jumpToEditPoint(1), 4],
    ['previous marker', (state: ReturnType<typeof useProjectStore.getState>) => state.jumpToPrevMarker(), 1],
    ['next marker', (state: ReturnType<typeof useProjectStore.getState>) => state.jumpToNextMarker(), 4],
  ] as const)('keeps a selected clip and pauses when jumping to %s', (_, jump, time) => {
    jump(useProjectStore.getState())
    const state = useProjectStore.getState()
    expect(state).toMatchObject({
      selectedClipId: sampleVideoClip.id,
      selectedClipIds: [sampleVideoClip.id],
      selectedMarkerId: null,
      playhead: time,
      playing: false,
      playbackRate: 1,
    })
    expect(selectInspectorClip(state)?.id).toBe(sampleVideoClip.id)
  })

  it('preserves both the primary clip and multi-selection across successive jumps', () => {
    const store = useProjectStore.getState()
    store.selectClips([sampleVideoClip.id, sampleImageClip.id])
    const before = useProjectStore.getState()
    store.jumpToEditPoint(1)
    store.jumpToPrevMarker()
    store.jumpToNextMarker()
    store.jumpToEditPoint(1)
    const after = useProjectStore.getState()
    expect(after).toMatchObject({
      selectedClipId: before.selectedClipId,
      selectedClipIds: before.selectedClipIds,
      selectedMarkerId: null,
      playhead: 5,
    })
    expect(selectInspectorClip(after)?.id).toBe(before.selectedClipId)
  })

  it('still selects the target marker when no clip is selected', () => {
    const store = useProjectStore.getState()
    store.selectClip(null)
    store.jumpToNextMarker()
    expect(useProjectStore.getState()).toMatchObject({
      selectedClipId: null, selectedClipIds: [], selectedMarkerId: lastMarker.id, playhead: 4,
    })
    store.jumpToPrevMarker()
    expect(useProjectStore.getState()).toMatchObject({
      selectedClipId: null, selectedClipIds: [], selectedMarkerId: firstMarker.id, playhead: 1,
    })
  })
})

describe('timeline keyboard and organisation edits', () => {
  beforeEach(() => {
    storage.clear()
    seedStore(
      [sampleVideoAsset, sampleImageAsset],
      [
        { ...sampleVideoClip, start: 0, duration: 4, trimOut: 4, labelColor: '#b91c1c' },
        { ...sampleImageClip, start: 4, duration: 3, labelColor: '#b91c1c' },
      ],
      2,
    )
  })

  it('selects every clip and clears the selection', () => {
    useProjectStore.getState().selectAllClips()
    expect(useProjectStore.getState().selectedClipIds).toHaveLength(2)
    useProjectStore.getState().clearSelection()
    expect(useProjectStore.getState().selectedClipIds).toEqual([])
  })

  it('nudges the selection without moving before zero and undoes as one step', () => {
    useProjectStore.getState().selectAllClips()
    useProjectStore.getState().nudgeSelected(-1)
    expect(useProjectStore.getState().clips.map((clip) => clip.start)).toEqual([0, 4])
    useProjectStore.getState().nudgeSelected(1)
    expect(useProjectStore.getState().clips.map((clip) => clip.start)).toEqual([1, 5])
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips.map((clip) => clip.start)).toEqual([0, 4])
  })

  it('splits every unlocked clip under the playhead as one undo step', () => {
    useProjectStore.getState().splitAllAtPlayhead()
    expect(useProjectStore.getState().clips.length).toBeGreaterThan(2)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips).toHaveLength(2)
  })

  it('selects clips that share a colour label', () => {
    useProjectStore.getState().selectClip(sampleVideoClip.id)
    useProjectStore.getState().selectClipsByLabel()
    expect(useProjectStore.getState().selectedClipIds.sort()).toEqual(['clip_1', 'clip_img'].sort())
  })

  it('disables clips, groups them and restores both with undo', () => {
    useProjectStore.getState().selectAllClips()
    useProjectStore.getState().toggleClipDisabled()
    expect(useProjectStore.getState().clips.every((clip) => clip.disabled)).toBe(true)
    useProjectStore.getState().groupSelected()
    expect(new Set(useProjectStore.getState().clips.map((clip) => clip.groupId)).size).toBe(1)
    useProjectStore.getState().undo()
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().clips.every((clip) => !clip.disabled && !clip.groupId)).toBe(true)
  })

  it('renames a clip and falls back when the name is cleared', () => {
    useProjectStore.getState().renameClip('clip_1', 'Hero shot')
    expect(useProjectStore.getState().clips[0].name).toBe('Hero shot')
    useProjectStore.getState().renameClip('clip_1', '   ')
    expect(useProjectStore.getState().clips[0].name).toBe('clip.mp4')
  })

  it('stores custom label names and track colour', () => {
    useProjectStore.getState().setLabelName('red', 'A-roll')
    expect(useProjectStore.getState().labelNames.red).toBe('A-roll')
    useProjectStore.getState().setTrackColor('track_video', '#b91c1c')
    expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_video')?.color).toBe('#b91c1c')
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().tracks.find((track) => track.id === 'track_video')?.color).toBeUndefined()
  })
})
