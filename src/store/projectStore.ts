import { create } from 'zustand'
import { createId } from '../lib/ids'
import { generateSampleVideoBlob } from '../lib/demo'
import { importMediaBlob, importMediaFile } from '../lib/media'
import {
  clearProjectSnapshot,
  loadProjectSnapshot,
  rehydrateAssets,
  saveProjectSnapshot,
} from '../lib/persist'
import { clamp, snapTime } from '../lib/time'
import { generateToneWav } from '../lib/wav'
import { clearMediaBlobs } from '../lib/idb'
import {
  DEFAULT_IMAGE_DURATION,
  MIN_CLIP_DURATION,
  PROJECT_HEIGHT,
  PROJECT_WIDTH,
  type MediaAsset,
  type ProjectSnapshot,
  type TimelineClip,
  type Track,
} from '../types'

const VIDEO_TRACK_ID = 'track_video'
const TEXT_TRACK_ID = 'track_text'
const AUDIO_TRACK_ID = 'track_audio'
const MAX_HISTORY = 50

function cloneClips(clips: TimelineClip[]): TimelineClip[] {
  return clips.map((clip) => ({ ...clip }))
}

function appendHistory(past: TimelineClip[][], snapshot: TimelineClip[]): TimelineClip[][] {
  const next = [...past, snapshot]
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next
}

export const DEFAULT_TRACKS: Track[] = [
  { id: VIDEO_TRACK_ID, kind: 'video', name: 'V1  Video / Image' },
  { id: TEXT_TRACK_ID, kind: 'text', name: 'T1  Text Overlay' },
  { id: AUDIO_TRACK_ID, kind: 'audio', name: 'A1  Audio' },
]

function clipEnd(clip: TimelineClip): number {
  return clip.start + clip.duration
}

function timelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0)
}

function nextStartOnTrack(clips: TimelineClip[], trackId: string): number {
  return clips
    .filter((clip) => clip.trackId === trackId)
    .reduce((max, clip) => Math.max(max, clipEnd(clip)), 0)
}

interface EditorState {
  projectName: string
  width: number
  height: number
  assets: MediaAsset[]
  tracks: Track[]
  clips: TimelineClip[]
  past: TimelineClip[][]
  future: TimelineClip[][]
  selectedClipId: string | null
  playhead: number
  playing: boolean
  volume: number
  muted: boolean
  pxPerSecond: number
  hydrated: boolean
  busyLabel: string | null
  exportProgress: number | null
  statusMessage: string | null
  duration: () => number
  setPlayhead: (time: number) => void
  setPlaying: (playing: boolean) => void
  togglePlay: () => void
  setVolume: (volume: number) => void
  toggleMute: () => void
  selectClip: (id: string | null) => void
  importFiles: (files: FileList | File[]) => Promise<void>
  addAssetToTimeline: (assetId: string) => void
  addTextOverlay: () => void
  updateClip: (id: string, patch: Partial<TimelineClip>) => void
  moveClip: (id: string, start: number) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number) => void
  splitSelected: () => void
  deleteSelected: () => void
  commitHistorySnapshot: (snapshot: TimelineClip[]) => void
  undo: () => void
  redo: () => void
  loadSampleProject: () => Promise<void>
  resetProject: () => Promise<void>
  hydrate: () => Promise<void>
  persist: () => void
  setBusyLabel: (label: string | null) => void
  setExportProgress: (progress: number | null) => void
  setStatusMessage: (message: string | null) => void
}

function snapshotFromState(state: EditorState): ProjectSnapshot {
  return {
    version: 1,
    projectName: state.projectName,
    width: state.width,
    height: state.height,
    assets: state.assets.map(({ objectUrl: _objectUrl, ...asset }) => asset),
    clips: state.clips,
    tracks: state.tracks,
  }
}

export const useProjectStore = create<EditorState>((set, get) => ({
  projectName: 'Untitled project',
  width: PROJECT_WIDTH,
  height: PROJECT_HEIGHT,
  assets: [],
  tracks: DEFAULT_TRACKS,
  clips: [],
  past: [],
  future: [],
  selectedClipId: null,
  playhead: 0,
  playing: false,
  volume: 1,
  muted: false,
  pxPerSecond: 80,
  hydrated: false,
  busyLabel: null,
  exportProgress: null,
  statusMessage: null,

  duration: () => Math.max(timelineDuration(get().clips), 1),

  setPlayhead: (time) => {
    const duration = get().duration()
    set({ playhead: clamp(snapTime(time), 0, duration) })
  },

  setPlaying: (playing) => set({ playing }),

  togglePlay: () => {
    const { playing, playhead, duration } = get()
    if (!playing && playhead >= duration() - 0.01) {
      set({ playhead: 0, playing: true })
      return
    }
    set({ playing: !playing })
  },

  setVolume: (volume) => set({ volume: clamp(volume, 0, 1), muted: volume === 0 ? get().muted : false }),

  toggleMute: () => set({ muted: !get().muted }),

  selectClip: (id) => set({ selectedClipId: id }),

  importFiles: async (files) => {
    const list = Array.from(files)
    if (list.length === 0) return
    set({ busyLabel: 'Importing media…', statusMessage: null })
    try {
      const imported: MediaAsset[] = []
      for (const file of list) {
        imported.push(await importMediaFile(file))
      }
      set((state) => ({ assets: [...state.assets, ...imported] }))
      for (const asset of imported) {
        get().addAssetToTimeline(asset.id)
      }
      set({ statusMessage: `Imported ${imported.length} file${imported.length === 1 ? '' : 's'}` })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Import failed'
      set({ statusMessage: message })
    } finally {
      set({ busyLabel: null })
      get().persist()
    }
  },

  addAssetToTimeline: (assetId) => {
    const asset = get().assets.find((item) => item.id === assetId)
    if (!asset) return
    const trackId = asset.kind === 'audio' ? AUDIO_TRACK_ID : VIDEO_TRACK_ID
    const start = nextStartOnTrack(get().clips, trackId)
    const duration = asset.kind === 'image' ? DEFAULT_IMAGE_DURATION : asset.duration
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId,
      assetId: asset.id,
      kind: asset.kind,
      name: asset.name,
      start,
      duration,
      trimIn: 0,
      trimOut: duration,
      volume: 1,
      opacity: 1,
    }
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: [...state.clips, clip],
      selectedClipId: clip.id,
    }))
    get().persist()
  },

  addTextOverlay: () => {
    const start = get().playhead
    const overlappingText = get().clips.filter(
      (clip) => clip.kind === 'text' && start < clip.start + clip.duration && start + 3 > clip.start,
    )
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId: TEXT_TRACK_ID,
      kind: 'text',
      name: 'Text overlay',
      start,
      duration: 3,
      trimIn: 0,
      trimOut: 3,
      volume: 1,
      opacity: 1,
      text: 'Your title here',
      fontSize: 56,
      color: '#ffffff',
      x: 0.5,
      y: overlappingText.length > 0 ? 0.18 : 0.82,
    }
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: [...state.clips, clip],
      selectedClipId: clip.id,
    }))
    get().persist()
  },

  updateClip: (id, patch) => {
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: state.clips.map((clip) => {
        if (clip.id !== id) return clip
        const next = { ...clip, ...patch }
        if (patch.duration !== undefined) {
          next.duration = Math.max(MIN_CLIP_DURATION, patch.duration)
          next.trimOut = next.trimIn + next.duration
        }
        if (patch.trimIn !== undefined || patch.trimOut !== undefined) {
          next.trimIn = Math.max(0, next.trimIn)
          next.trimOut = Math.max(next.trimIn + MIN_CLIP_DURATION, next.trimOut)
          next.duration = next.trimOut - next.trimIn
        }
        return next
      }),
    }))
    get().persist()
  },

  moveClip: (id, start) => {
    set((state) => ({
      clips: state.clips.map((clip) =>
        clip.id === id ? { ...clip, start: Math.max(0, snapTime(start)) } : clip,
      ),
    }))
  },

  trimClip: (id, edge, time) => {
    set((state) => ({
      clips: state.clips.map((clip) => {
        if (clip.id !== id) return clip
        const asset = clip.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
        const sourceDuration =
          clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated'
            ? Number.POSITIVE_INFINITY
            : (asset?.duration ?? clip.trimOut)

        if (edge === 'start') {
          const maxStart = clip.start + clip.duration - MIN_CLIP_DURATION
          const nextStart = clamp(time, Math.max(0, clip.start - clip.trimIn), maxStart)
          const delta = nextStart - clip.start
          return {
            ...clip,
            start: nextStart,
            trimIn: clip.trimIn + delta,
            duration: clip.duration - delta,
          }
        }

        const nextEnd = clamp(time, clip.start + MIN_CLIP_DURATION, clip.start + (sourceDuration - clip.trimIn))
        const duration = nextEnd - clip.start
        return {
          ...clip,
          duration,
          trimOut: clip.trimIn + duration,
        }
      }),
    }))
  },

  splitSelected: () => {
    const { selectedClipId, clips, playhead } = get()
    const clip = clips.find((item) => item.id === selectedClipId)
    if (!clip) return
    if (playhead <= clip.start + MIN_CLIP_DURATION || playhead >= clip.start + clip.duration - MIN_CLIP_DURATION) {
      set({ statusMessage: 'Move the playhead inside the selected clip to split it.' })
      return
    }
    const offset = playhead - clip.start
    const left: TimelineClip = {
      ...clip,
      duration: offset,
      trimOut: clip.trimIn + offset,
    }
    const right: TimelineClip = {
      ...clip,
      id: createId('clip'),
      start: playhead,
      duration: clip.duration - offset,
      trimIn: clip.trimIn + offset,
    }
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: clips.flatMap((item) => (item.id === clip.id ? [left, right] : [item])),
      selectedClipId: right.id,
      statusMessage: 'Clip split at playhead',
    }))
    get().persist()
  },

  deleteSelected: () => {
    const { selectedClipId, clips } = get()
    if (!selectedClipId) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: clips.filter((clip) => clip.id !== selectedClipId),
      selectedClipId: null,
    }))
    get().persist()
  },

  commitHistorySnapshot: (snapshot) => {
    set((state) => ({
      past: appendHistory(state.past, cloneClips(snapshot)),
      future: [],
    }))
  },

  undo: () => {
    const { past, clips, selectedClipId } = get()
    if (past.length === 0) return
    const previous = past[past.length - 1]
    const nextPast = past.slice(0, -1)
    set((state) => ({
      clips: cloneClips(previous),
      past: nextPast,
      future: [cloneClips(clips), ...state.future].slice(0, MAX_HISTORY),
      selectedClipId: previous.some((clip) => clip.id === selectedClipId) ? selectedClipId : null,
      statusMessage: 'Undid last edit',
    }))
    get().persist()
  },

  redo: () => {
    const { future, clips, selectedClipId } = get()
    if (future.length === 0) return
    const [next, ...rest] = future
    set((state) => ({
      clips: cloneClips(next),
      past: appendHistory(state.past, cloneClips(clips)),
      future: rest,
      selectedClipId: next.some((clip) => clip.id === selectedClipId) ? selectedClipId : null,
      statusMessage: 'Redid edit',
    }))
    get().persist()
  },

  loadSampleProject: async () => {
    set({ busyLabel: 'Building sample project…', playing: false, statusMessage: null })
    try {
      await get().resetProject()
      const audioBlob = generateToneWav(5)
      const audioAsset = await importMediaBlob(audioBlob, 'sample-tone.wav', 'audio')

      let videoAsset: MediaAsset | null = null
      try {
        const videoBlob = await generateSampleVideoBlob(5)
        videoAsset = await importMediaBlob(videoBlob, 'sample-demo.webm', 'video')
        if (videoAsset.duration < 1) {
          videoAsset = { ...videoAsset, duration: 5 }
        }
      } catch {
        videoAsset = null
      }

      const clips: TimelineClip[] = []
      const assets: MediaAsset[] = [audioAsset]

      if (videoAsset) {
        assets.unshift(videoAsset)
        clips.push({
          id: createId('clip'),
          trackId: VIDEO_TRACK_ID,
          assetId: videoAsset.id,
          kind: 'video',
          name: videoAsset.name,
          start: 0,
          duration: videoAsset.duration,
          trimIn: 0,
          trimOut: videoAsset.duration,
          volume: 0,
          opacity: 1,
        })
      } else {
        clips.push({
          id: createId('clip'),
          trackId: VIDEO_TRACK_ID,
          kind: 'generated',
          name: 'Sample canvas',
          start: 0,
          duration: 5,
          trimIn: 0,
          trimOut: 5,
          volume: 0,
          opacity: 1,
        })
      }

      clips.push({
        id: createId('clip'),
        trackId: AUDIO_TRACK_ID,
        assetId: audioAsset.id,
        kind: 'audio',
        name: audioAsset.name,
        start: 0,
        duration: audioAsset.duration,
        trimIn: 0,
        trimOut: audioAsset.duration,
        volume: 0.7,
        opacity: 1,
      })

      clips.push({
        id: createId('clip'),
        trackId: TEXT_TRACK_ID,
        kind: 'text',
        name: 'Welcome title',
        start: 0.4,
        duration: 3.4,
        trimIn: 0,
        trimOut: 3.4,
        volume: 1,
        opacity: 1,
        text: 'Edit privately. Keep it local.',
        fontSize: 52,
        color: '#ffffff',
        x: 0.5,
        y: 0.84,
      })

      set({
        projectName: 'Sample project',
        assets,
        clips,
        past: [],
        future: [],
        selectedClipId: clips[0]?.id ?? null,
        playhead: 0,
        statusMessage: 'Sample project loaded — press Play to preview',
      })
      get().persist()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load sample project'
      set({ statusMessage: message })
    } finally {
      set({ busyLabel: null })
    }
  },

  resetProject: async () => {
    for (const asset of get().assets) {
      URL.revokeObjectURL(asset.objectUrl)
    }
    await clearMediaBlobs()
    clearProjectSnapshot()
    set({
      projectName: 'Untitled project',
      assets: [],
      clips: [],
      past: [],
      future: [],
      tracks: DEFAULT_TRACKS,
      selectedClipId: null,
      playhead: 0,
      playing: false,
    })
  },

  hydrate: async () => {
    const snapshot = loadProjectSnapshot()
    if (!snapshot) {
      set({ hydrated: true })
      return
    }
    const assets = await rehydrateAssets(snapshot.assets)
    set({
      projectName: snapshot.projectName,
      width: snapshot.width,
      height: snapshot.height,
      assets,
      clips: snapshot.clips.filter((clip) => !clip.assetId || assets.some((asset) => asset.id === clip.assetId) || clip.kind === 'generated' || clip.kind === 'text'),
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      hydrated: true,
      statusMessage: assets.length > 0 || snapshot.clips.length > 0 ? 'Restored local project' : null,
    })
  },

  persist: () => {
    saveProjectSnapshot(snapshotFromState(get()))
  },

  setBusyLabel: (busyLabel) => set({ busyLabel }),
  setExportProgress: (exportProgress) => set({ exportProgress }),
  setStatusMessage: (statusMessage) => set({ statusMessage }),
}))
