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
import { clearMediaBlobs, deleteMediaBlob } from '../lib/idb'
import { mediaRuntime } from '../engine/runtime'
import {
  DEFAULT_IMAGE_DURATION,
  MIN_CLIP_DURATION,
  PROJECT_HEIGHT,
  PROJECT_WIDTH,
  type MediaAsset,
  type ProjectSnapshot,
  type TimelineClip,
  type TimelineMarker,
  type Track,
} from '../types'

export const DEFAULT_MARKER_COLOR = '#ff6b4a'

export function snapToMarkerTime(
  time: number,
  markers: TimelineMarker[],
  pxPerSecond: number,
  thresholdPx = 8,
): number {
  const safe = Math.max(0, time)
  const thresholdSec = thresholdPx / Math.max(pxPerSecond, 1)
  let closest = safe
  let bestDistance = thresholdSec
  for (const marker of markers) {
    const distance = Math.abs(safe - marker.time)
    if (distance <= bestDistance) {
      bestDistance = distance
      closest = marker.time
    }
  }
  return snapTime(closest)
}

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
  return clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 1)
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
  markers: TimelineMarker[]
  past: TimelineClip[][]
  future: TimelineClip[][]
  selectedClipId: string | null
  selectedMarkerId: string | null
  playhead: number
  playing: boolean
  playbackRate: number
  volume: number
  muted: boolean
  pxPerSecond: number
  hydrated: boolean
  busyLabel: string | null
  exportProgress: number | null
  saveFailed: boolean
  statusMessage: string | null
  duration: () => number
  setPlayhead: (time: number) => void
  setPlaying: (playing: boolean) => void
  togglePlay: () => void
  shuttleBackward: () => void
  pausePlayback: () => void
  shuttleForward: () => void
  stepFrame: (frames: number) => void
  setVolume: (volume: number) => void
  toggleMute: () => void
  setCanvasSize: (width: number, height: number) => void
  selectClip: (id: string | null) => void
  selectMarker: (id: string | null) => void
  addMarker: (time?: number) => void
  updateMarker: (id: string, patch: Partial<TimelineMarker>) => void
  moveMarker: (id: string, time: number) => void
  deleteMarker: (id: string) => void
  jumpToPrevMarker: () => void
  jumpToNextMarker: () => void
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
  setPxPerSecond: (value: number, minimum?: number) => void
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
    markers: state.markers,
  }
}

function applyClipEdit(state: EditorState, clips: TimelineClip[]) {
  const end = timelineDuration(clips)
  return state.playhead >= end
    ? { clips, playhead: end, playing: false }
    : { clips }
}

export const useProjectStore = create<EditorState>((set, get) => ({
  projectName: 'Untitled project',
  width: PROJECT_WIDTH,
  height: PROJECT_HEIGHT,
  assets: [],
  tracks: DEFAULT_TRACKS,
  clips: [],
  markers: [],
  past: [],
  future: [],
  selectedClipId: null,
  selectedMarkerId: null,
  playhead: 0,
  playing: false,
  playbackRate: 1,
  volume: 1,
  muted: false,
  pxPerSecond: 80,
  hydrated: false,
  busyLabel: null,
  exportProgress: null,
  saveFailed: false,
  statusMessage: null,

  duration: () => timelineDuration(get().clips),

  setPlayhead: (time) => {
    const duration = get().duration()
    const snapped = snapToMarkerTime(time, get().markers, get().pxPerSecond)
    set({ playhead: clamp(snapped, 0, duration) })
  },

  setPlaying: (playing) => set({ playing, playbackRate: playing ? get().playbackRate : 1 }),

  togglePlay: () => {
    const { playing, playhead, duration } = get()
    if (!playing && playhead >= duration()) {
      set({ playhead: 0, playing: true, playbackRate: 1 })
      return
    }
    set({ playing: !playing, playbackRate: 1 })
  },

  shuttleBackward: () => {
    const { playing, playbackRate, playhead, duration } = get()
    let nextRate = -1
    if (playing && playbackRate < 0) {
      nextRate = playbackRate === -1 ? -2 : -4
    }
    const nextPlayhead = playhead <= 0 ? duration() : playhead
    set({ playing: true, playbackRate: nextRate, playhead: nextPlayhead })
  },

  pausePlayback: () => set({ playing: false, playbackRate: 1 }),

  shuttleForward: () => {
    const { playing, playbackRate, playhead, duration } = get()
    let nextRate = 1
    if (playing && playbackRate > 0) {
      nextRate = playbackRate === 1 ? 2 : 4
    }
    const nextPlayhead = playhead >= duration() ? 0 : playhead
    set({ playing: true, playbackRate: nextRate, playhead: nextPlayhead })
  },

  stepFrame: (frames) => {
    const { playhead, duration } = get()
    const frameDuration = 1 / 30
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(playhead + frames * frameDuration, 0, duration()),
    })
  },

  setVolume: (volume) => set({ volume: clamp(volume, 0, 1), muted: volume <= 0 }),

  toggleMute: () => set(({ muted, volume }) => ({
    muted: !muted,
    volume: muted && volume === 0 ? 0.5 : volume,
  })),

  setCanvasSize: (width, height) => {
    set({ width, height })
    get().persist()
  },

  selectClip: (id) => set((state) => ({
    selectedClipId: id,
    selectedMarkerId: id ? null : state.selectedMarkerId,
  })),

  selectMarker: (id) => set((state) => ({
    selectedMarkerId: id,
    selectedClipId: id ? null : state.selectedClipId,
  })),

  addMarker: (time) => {
    const { playhead, markers, duration } = get()
    const markerTime = clamp(snapTime(time ?? playhead), 0, duration())
    const marker: TimelineMarker = {
      id: createId('marker'),
      time: markerTime,
      label: `Marker ${markers.length + 1}`,
      color: DEFAULT_MARKER_COLOR,
    }
    set((state) => ({
      markers: [...state.markers, marker].sort((a, b) => a.time - b.time),
      selectedMarkerId: marker.id,
      selectedClipId: null,
      statusMessage: `Added ${marker.label}`,
    }))
    get().persist()
  },

  updateMarker: (id, patch) => {
    set((state) => ({
      markers: state.markers
        .map((marker) => {
          if (marker.id !== id) return marker
          const next = { ...marker, ...patch }
          if (patch.time !== undefined) {
            next.time = Number.isFinite(patch.time) ? Math.max(0, snapTime(patch.time)) : marker.time
          }
          return next
        })
        .sort((a, b) => a.time - b.time),
    }))
    get().persist()
  },

  moveMarker: (id, time) => {
    const safeTime = Math.max(0, snapTime(time))
    set((state) => ({
      markers: state.markers
        .map((marker) => (marker.id === id ? { ...marker, time: safeTime } : marker))
        .sort((a, b) => a.time - b.time),
    }))
  },

  deleteMarker: (id) => {
    set((state) => ({
      markers: state.markers.filter((marker) => marker.id !== id),
      selectedMarkerId: state.selectedMarkerId === id ? null : state.selectedMarkerId,
    }))
    get().persist()
  },

  jumpToPrevMarker: () => {
    const { markers, playhead } = get()
    const prev = [...markers]
      .sort((a, b) => a.time - b.time)
      .reverse()
      .find((marker) => marker.time < playhead - 0.01)
    if (!prev) return
    set({ playing: false, playbackRate: 1, playhead: prev.time, selectedMarkerId: prev.id, selectedClipId: null })
  },

  jumpToNextMarker: () => {
    const { markers, playhead, duration } = get()
    const next = [...markers]
      .sort((a, b) => a.time - b.time)
      .find((marker) => marker.time > playhead + 0.01)
    if (!next) return
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(next.time, 0, duration()),
      selectedMarkerId: next.id,
      selectedClipId: null,
    })
  },

  importFiles: async (files) => {
    if (get().busyLabel) return
    const list = Array.from(files)
    if (list.length === 0) return
    set({ busyLabel: 'Importing media…', statusMessage: null })
    const imported: MediaAsset[] = []
    try {
      for (const file of list) {
        imported.push(await importMediaFile(file))
      }
      set((state) => ({ assets: [...state.assets, ...imported] }))
      for (const asset of imported) {
        get().addAssetToTimeline(asset.id)
      }
      set({ statusMessage: `Imported ${imported.length} file${imported.length === 1 ? '' : 's'}` })
    } catch (error) {
      for (const asset of imported) {
        URL.revokeObjectURL(asset.objectUrl)
        await deleteMediaBlob(asset.id).catch(() => undefined)
      }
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
    const freeY = [0.82, 0.18, 0.5, 0.34, 0.66].find((y) =>
      overlappingText.every((item) => Math.abs((item.y ?? 0.82) - y) >= 0.15),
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
      y: freeY ?? 0.18,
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
    set((state) => {
      const clips = state.clips.map((clip) => {
        if (clip.id !== id) return clip
        const asset = clip.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
        const sourceDuration =
          clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated'
            ? Number.POSITIVE_INFINITY
            : (asset?.duration ?? clip.trimOut)

        const next: TimelineClip = { ...clip, ...patch }

        if (patch.start !== undefined) {
          next.start = Number.isFinite(patch.start) ? Math.max(0, patch.start) : clip.start
        }
        if (patch.volume !== undefined) {
          next.volume = Number.isFinite(patch.volume) ? clamp(patch.volume, 0, 1) : clip.volume
        }
        if (patch.opacity !== undefined) {
          next.opacity = Number.isFinite(patch.opacity) ? clamp(patch.opacity, 0, 1) : clip.opacity
        }
        if (patch.fontSize !== undefined) {
          next.fontSize = Number.isFinite(patch.fontSize)
            ? clamp(patch.fontSize, 12, 160)
            : clip.fontSize
        }
        if (patch.x !== undefined) {
          next.x = Number.isFinite(patch.x) ? clamp(patch.x, 0, 1) : clip.x
        }
        if (patch.y !== undefined) {
          next.y = Number.isFinite(patch.y) ? clamp(patch.y, 0, 1) : clip.y
        }
        if (patch.duration !== undefined) {
          const validDuration = Number.isFinite(patch.duration) ? patch.duration : clip.duration
          const maxDuration = Math.max(MIN_CLIP_DURATION, sourceDuration - next.trimIn)
          next.duration = clamp(validDuration, MIN_CLIP_DURATION, maxDuration)
          next.trimOut = next.trimIn + next.duration
        }
        if (patch.trimIn !== undefined || patch.trimOut !== undefined) {
          const rawIn = Number.isFinite(next.trimIn) ? next.trimIn : clip.trimIn
          const rawOut = Number.isFinite(next.trimOut) ? next.trimOut : clip.trimOut
          const limit = patch.trimOut === undefined ? Math.min(sourceDuration, rawOut) : sourceDuration
          const maxTrimIn = Math.max(0, limit - MIN_CLIP_DURATION)
          next.trimIn = clamp(rawIn, 0, maxTrimIn)
          next.trimOut = clamp(rawOut, next.trimIn + MIN_CLIP_DURATION, sourceDuration)
          next.duration = next.trimOut - next.trimIn
        }
        const changed = (Object.keys(next) as (keyof TimelineClip)[]).some((key) => next[key] !== clip[key])
        return changed ? next : clip
      })
      if (clips.every((clip, index) => clip === state.clips[index])) return state
      return {
        ...applyClipEdit(state, clips),
        past: appendHistory(state.past, cloneClips(state.clips)),
        future: [],
      }
    })
    get().persist()
  },

  moveClip: (id, start) => {
    const { markers, pxPerSecond } = get()
    const snapped = snapToMarkerTime(start, markers, pxPerSecond)
    set((state) => {
      const clips = state.clips.map((clip) =>
        clip.id === id ? { ...clip, start: Math.max(0, snapped) } : clip,
      )
      return applyClipEdit(state, clips)
    })
  },

  trimClip: (id, edge, time) => {
    const { markers, pxPerSecond } = get()
    const snappedTime = snapToMarkerTime(time, markers, pxPerSecond)
    set((state) => {
      const clips = state.clips.map((clip) => {
        if (clip.id !== id) return clip
        const asset = clip.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
        const sourceDuration =
          clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated'
            ? Number.POSITIVE_INFINITY
            : (asset?.duration ?? clip.trimOut)

        if (edge === 'start') {
          const maxStart = clip.start + clip.duration - MIN_CLIP_DURATION
          const nextStart = clamp(snappedTime, Math.max(0, clip.start - clip.trimIn), maxStart)
          const delta = nextStart - clip.start
          return {
            ...clip,
            start: nextStart,
            trimIn: clip.trimIn + delta,
            duration: clip.duration - delta,
          }
        }

        const nextEnd = clamp(snappedTime, clip.start + MIN_CLIP_DURATION, clip.start + (sourceDuration - clip.trimIn))
        const duration = nextEnd - clip.start
        return {
          ...clip,
          duration,
          trimOut: clip.trimIn + duration,
        }
      })
      return applyClipEdit(state, clips)
    })
  },

  splitSelected: () => {
    const { selectedClipId, clips, playhead } = get()
    const clip = clips.find((item) => item.id === selectedClipId)
    if (!clip) return
    const offset = playhead - clip.start
    // Subtracting decimal timestamps can put an exact boundary a few ulps below the minimum.
    const tolerance = Number.EPSILON * Math.max(1, playhead, clip.start + clip.duration) * 2
    if (Math.min(offset, clip.duration - offset) + tolerance < MIN_CLIP_DURATION) {
      set({ statusMessage: `Each side of the split must be at least ${MIN_CLIP_DURATION} s long.` })
      return
    }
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
      ...applyClipEdit(state, clips.filter((clip) => clip.id !== selectedClipId)),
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
    const restored = previous.length === clips.length + 1
      ? previous.find((clip, index) => clip.id !== clips[index]?.id)
      : undefined
    set((state) => ({
      ...applyClipEdit(state, cloneClips(previous)),
      past: nextPast,
      future: [cloneClips(clips), ...state.future].slice(0, MAX_HISTORY),
      selectedClipId: previous.some((clip) => clip.id === selectedClipId) ? selectedClipId : restored?.id ?? null,
      statusMessage: 'Undid last edit',
    }))
    get().persist()
  },

  redo: () => {
    const { future, clips, selectedClipId } = get()
    if (future.length === 0) return
    const [next, ...rest] = future
    set((state) => ({
      ...applyClipEdit(state, cloneClips(next)),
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
      const audioBlob = generateToneWav(5)

      let videoBlob: Blob | null = null
      try {
        videoBlob = await generateSampleVideoBlob(5)
      } catch {
        videoBlob = null
      }

      await get().resetProject()
      const audioAsset = await importMediaBlob(audioBlob, 'sample-tone.wav', 'audio')

      let videoAsset: MediaAsset | null = null
      if (videoBlob) {
        try {
          videoAsset = await importMediaBlob(videoBlob, 'sample-demo.webm', 'video')
          if (videoAsset.duration < 1) {
            videoAsset = { ...videoAsset, duration: 5 }
          }
        } catch {
          videoAsset = null
        }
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
        width: PROJECT_WIDTH,
        height: PROJECT_HEIGHT,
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
    mediaRuntime.dispose()
    for (const asset of get().assets) {
      URL.revokeObjectURL(asset.objectUrl)
    }
    await clearMediaBlobs()
    clearProjectSnapshot()
    set({
      projectName: 'Untitled project',
      assets: [],
      clips: [],
      markers: [],
      past: [],
      future: [],
      tracks: DEFAULT_TRACKS,
      selectedClipId: null,
      selectedMarkerId: null,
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
      markers: snapshot.markers ?? [],
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      hydrated: true,
      statusMessage: assets.length > 0 || snapshot.clips.length > 0 ? 'Restored local project' : null,
    })
  },

  persist: () => {
    set({ saveFailed: !saveProjectSnapshot(snapshotFromState(get())) })
  },

  setPxPerSecond: (value, minimum = 20) => set({ pxPerSecond: clamp(value, minimum, 240) }),

  setBusyLabel: (busyLabel) => set({ busyLabel }),
  setExportProgress: (exportProgress) => set({ exportProgress }),
  setStatusMessage: (statusMessage) => set({ statusMessage }),
}))
