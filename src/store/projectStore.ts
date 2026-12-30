import { create } from 'zustand'
import { createId } from '../lib/ids'
import { clampClipVolume, isChannelMode } from '../lib/audioMix'
import { clampFadeDuration, clampFades, sliceFades, supportsVisualFade } from '../lib/fade'
import { generateSampleVideoBlob } from '../lib/demo'
import { writeRecoverySnapshot } from '../lib/recovery'
import { importMediaBlob, importMediaFile } from '../lib/media'
import {
  clearProjectSnapshot,
  loadProjectHistory,
  loadProjectSnapshot,
  rehydrateAssets,
  saveProjectHistory,
  saveProjectSnapshot,
  type SavedHistoryEntry,
} from '../lib/persist'
import { nextEditPoint } from '../lib/editPoints'
import { isPreviewRate, type PreviewRate } from '../lib/playback'
import { DEFAULT_PX_PER_SECOND, maxTimelineZoom } from '../lib/layout'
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
let activeClipEdit: { session: symbol; clipId: string } | null = null

function cloneClips(clips: TimelineClip[]): TimelineClip[] {
  return clips.map((clip) => ({ ...clip }))
}

type MarkerEdit = { markers: TimelineMarker[]; session?: symbol }
type SplitEdit = { clips: TimelineClip[]; fromId: string; toId: string }
type TrackEdit = { tracks: Track[] }
type HistoryEntry = SplitEdit | TimelineClip[] | { width: number; height: number } | MarkerEdit | TrackEdit

function recordMarkers(state: EditorState, session?: symbol) {
  const last = state.past[state.past.length - 1]
  const grouped = session && last && 'markers' in last && last.session === session
  return {
    past: grouped ? state.past : appendHistory(state.past, { markers: state.markers, session }),
    future: [],
  }
}

function restoreMarkers(state: EditorState, entry: MarkerEdit) {
  const selected = entry.markers.some((marker) => marker.id === state.selectedMarkerId)
  return { markers: entry.markers, selectedMarkerId: selected ? state.selectedMarkerId : null }
}

function appendHistory(past: HistoryEntry[], snapshot: HistoryEntry): HistoryEntry[] {
  activeClipEdit = null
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

function markerExtent(markers: TimelineMarker[]): number {
  return markers.reduce((max, marker) => Math.max(max, marker.time), 0)
}

function seekLimit(clips: TimelineClip[], markers: TimelineMarker[]): number {
  return Math.max(timelineDuration(clips), markerExtent(markers))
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
  clipboard: TimelineClip[]
  markers: TimelineMarker[]
  past: HistoryEntry[]
  future: HistoryEntry[]
  selectedClipId: string | null
  selectedClipIds: string[]
  selectedMarkerId: string | null
  playhead: number
  playing: boolean
  playbackRate: number
  previewRate: PreviewRate
  loopPlayback: boolean
  volume: number
  muted: boolean
  pxPerSecond: number
  zoomMode: 'initial' | 'fit' | 'manual'
  timelineScrollLeft: number
  hydrated: boolean
  busyLabel: string | null
  exportProgress: number | null
  saveFailed: boolean
  statusMessage: string | null
  duration: () => number
  seekLimit: () => number
  setPlayhead: (time: number) => void
  setPlaying: (playing: boolean) => void
  togglePlay: () => void
  toggleLoop: () => void
  setPreviewRate: (rate: number) => void
  shuttleBackward: () => void
  pausePlayback: () => void
  shuttleForward: () => void
  stepFrame: (frames: number) => void
  setVolume: (volume: number) => void
  toggleMute: () => void
  setCanvasSize: (width: number, height: number) => void
  selectClip: (id: string | null, mode?: 'replace' | 'toggle' | 'range') => void
  selectClips: (ids: string[]) => void
  selectMarker: (id: string | null) => void
  addMarker: (time?: number) => void
  updateMarker: (id: string, patch: Partial<TimelineMarker>, session?: symbol) => void
  moveMarker: (id: string, time: number) => void
  deleteMarker: (id: string) => void
  jumpToPrevMarker: () => void
  jumpToNextMarker: () => void
  jumpToEditPoint: (direction: 1 | -1) => void
  importFiles: (files: FileList | File[]) => Promise<void>
  addAssetToTimeline: (assetId: string) => void
  addTextOverlay: () => void
  updateClip: (id: string, patch: Partial<TimelineClip>, session?: symbol) => void
  moveClip: (id: string, start: number) => void
  moveClips: (updates: Array<{ id: string; start: number }>) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number) => void
  setClipFade: (id: string, edge: 'in' | 'out', seconds: number) => void
  setClipLabelColor: (hex: string | null) => void
  toggleTrackMute: (id: string) => void
  toggleTrackSolo: (id: string, exclusive?: boolean) => void
  splitSelected: () => void
  deleteSelected: () => void
  copySelected: () => void
  pasteClipboard: () => void
  duplicateSelected: () => void
  commitHistorySnapshot: (snapshot: TimelineClip[]) => void
  undo: () => void
  redo: () => void
  loadSampleProject: () => Promise<void>
  resetProject: () => Promise<void>
  resetProjectKeepMedia: () => Promise<void>
  hydrate: () => Promise<void>
  persist: () => void
  restoreSnapshot: (snapshot: ProjectSnapshot) => Promise<void>
  setPxPerSecond: (value: number, minimum?: number) => void
  setZoomMode: (mode: 'initial' | 'fit' | 'manual') => void
  setTimelineScrollLeft: (left: number) => void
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
    pxPerSecond: state.pxPerSecond,
    zoomMode: state.zoomMode === 'fit' ? 'fit' : 'manual',
    timelineScrollLeft: state.timelineScrollLeft,
  }
}

function serializeHistoryEntry(entry: HistoryEntry): SavedHistoryEntry {
  if (Array.isArray(entry)) return cloneClips(entry)
  if ('markers' in entry) return { markers: entry.markers.map((marker) => ({ ...marker })) }
  if ('fromId' in entry) {
    return { clips: cloneClips(entry.clips), fromId: entry.fromId, toId: entry.toId }
  }
  if ('tracks' in entry) return { tracks: entry.tracks.map((track) => ({ ...track })) }
  return { width: entry.width, height: entry.height }
}

function historyFromState(state: EditorState) {
  return {
    version: 1 as const,
    past: state.past.map(serializeHistoryEntry),
    future: state.future.map(serializeHistoryEntry),
  }
}

function applyClipEdit(state: EditorState, clips: TimelineClip[]) {
  const end = timelineDuration(clips)
  return state.playhead >= end
    ? { clips, playhead: end, playing: false }
    : { clips }
}

function restoreSplit(state: EditorState, edit: SplitEdit) {
  const remap = (id: string) => id === edit.fromId ? edit.toId : id
  return {
    ...applyClipEdit(state, cloneClips(edit.clips)),
    selectedClipId: state.selectedClipId ? remap(state.selectedClipId) : null,
    selectedClipIds: [...new Set(state.selectedClipIds.map(remap))],
  }
}

function reverseSplit(edit: SplitEdit, clips: TimelineClip[]): SplitEdit {
  return { clips: cloneClips(clips), fromId: edit.toId, toId: edit.fromId }
}

function primaryInSelection(ids: string[], preferred: string | null) {
  return preferred && ids.includes(preferred) ? preferred : ids[ids.length - 1] ?? null
}

export function selectInspectorClip(state: EditorState) {
  const id = primaryInSelection(state.selectedClipIds, state.selectedClipId)
  return state.clips.find((clip) => clip.id === id)
}

export const useProjectStore = create<EditorState>((set, get) => ({
  projectName: 'Untitled project',
  width: PROJECT_WIDTH,
  height: PROJECT_HEIGHT,
  assets: [],
  tracks: DEFAULT_TRACKS,
  clips: [],
  clipboard: [],
  markers: [],
  past: [],
  future: [],
  selectedClipId: null,
  selectedClipIds: [],
  selectedMarkerId: null,
  playhead: 0,
  playing: false,
  playbackRate: 1,
  previewRate: 1,
  loopPlayback: false,
  volume: 1,
  muted: false,
  pxPerSecond: DEFAULT_PX_PER_SECOND,
  zoomMode: 'initial',
  timelineScrollLeft: 0,
  hydrated: false,
  busyLabel: null,
  exportProgress: null,
  saveFailed: false,
  statusMessage: null,

  duration: () => timelineDuration(get().clips),

  seekLimit: () => seekLimit(get().clips, get().markers),

  setPlayhead: (time) => {
    const duration = get().seekLimit()
    const snapped = snapToMarkerTime(time, get().markers, get().pxPerSecond)
    set({ playhead: clamp(snapped, 0, duration) })
  },

  setPlaying: (playing) => set({ playing, playbackRate: playing ? get().playbackRate : 1 }),

  togglePlay: () => {
    const { playing, playhead, duration } = get()
    if (!playing && playhead >= duration()) {
      set({ playhead: 0, playing: true, playbackRate: get().previewRate })
      return
    }
    set({ playing: !playing, playbackRate: playing ? 1 : get().previewRate })
  },

  toggleLoop: () => set(({ loopPlayback }) => ({ loopPlayback: !loopPlayback })),

  setPreviewRate: (rate) => {
    if (!isPreviewRate(rate)) return
    const { playing, playbackRate } = get()
    const shuttle = playing && playbackRate !== get().previewRate
    set({
      previewRate: rate,
      playbackRate: shuttle ? playbackRate : playing ? rate : playbackRate,
    })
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
    const { playhead, seekLimit } = get()
    const frameDuration = 1 / 30
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(playhead + frames * frameDuration, 0, seekLimit()),
    })
  },

  setVolume: (volume) => set({ volume: clamp(volume, 0, 1), muted: volume <= 0 }),

  toggleMute: () => set(({ muted, volume }) => ({
    muted: !muted,
    volume: muted && volume === 0 ? 0.5 : volume,
  })),

  setCanvasSize: (width, height) => {
    const state = get()
    if (state.width === width && state.height === height) return
    set({
      width, height,
      past: appendHistory(state.past, { width: state.width, height: state.height }),
      future: [],
    })
    get().persist()
  },

  selectClip: (id, mode = 'replace') => {
    if (!id) {
      set({ selectedClipId: null, selectedClipIds: [] })
      return
    }
    const { clips, selectedClipId, selectedClipIds } = get()
    if (mode === 'toggle') {
      const exists = selectedClipIds.includes(id)
      const nextIds = exists
        ? selectedClipIds.filter((item) => item !== id)
        : [...selectedClipIds, id]
      const nextPrimary = exists
        ? primaryInSelection(nextIds, selectedClipId)
        : id
      set({ selectedClipIds: nextIds, selectedClipId: nextPrimary, selectedMarkerId: null })
      return
    }
    if (mode === 'range' && selectedClipId) {
      const anchor = clips.find((clip) => clip.id === selectedClipId)
      const target = clips.find((clip) => clip.id === id)
      if (anchor && target) {
        const rangeStart = Math.min(anchor.start, target.start)
        const rangeEnd = Math.max(clipEnd(anchor), clipEnd(target))
        const nextIds = clips
          .filter((clip) => clipEnd(clip) > rangeStart && clip.start < rangeEnd)
          .map((clip) => clip.id)
        set({
          selectedClipIds: nextIds.length > 0 ? nextIds : [id],
          selectedClipId: id,
          selectedMarkerId: null,
        })
        return
      }
    }
    set({ selectedClipId: id, selectedClipIds: [id], selectedMarkerId: null })
  },

  selectClips: (ids) => {
    const unique = Array.from(new Set(ids))
    set({
      selectedClipIds: unique,
      selectedClipId: unique[unique.length - 1] ?? null,
      ...(unique.length > 0 ? { selectedMarkerId: null } : {}),
    })
  },

  selectMarker: (id) => set((state) => ({
    selectedMarkerId: id,
    selectedClipId: id ? null : state.selectedClipId,
    selectedClipIds: id ? [] : state.selectedClipIds,
  })),

  addMarker: (time) => {
    const { playhead, markers } = get()
    const markerTime = clamp(snapTime(time ?? playhead), 0, get().seekLimit())
    const marker: TimelineMarker = {
      id: createId('marker'),
      time: markerTime,
      label: `Marker ${markers.length + 1}`,
      color: DEFAULT_MARKER_COLOR,
    }
    set((state) => ({
      ...recordMarkers(state),
      markers: [...state.markers, marker].sort((a, b) => a.time - b.time),
      selectedMarkerId: marker.id,
      selectedClipId: null,
      selectedClipIds: [],
      statusMessage: `Added ${marker.label}`,
    }))
    get().persist()
  },

  updateMarker: (id, patch, session) => {
    const state = get()
    const marker = state.markers.find((item) => item.id === id)
    if (!marker) return
    const next = { ...marker, ...patch, id }
    next.time = patch.time !== undefined && Number.isFinite(patch.time)
      ? Math.max(0, snapTime(patch.time)) : marker.time
    if (next.time === marker.time && next.label === marker.label && next.color === marker.color) return
    set({
      ...recordMarkers(state, session),
      markers: state.markers.map((item) => item.id === id ? next : item).sort((a, b) => a.time - b.time),
    })
    get().persist()
  },

  moveMarker: (id, time) => get().updateMarker(id, { time }),

  deleteMarker: (id) => {
    if (!get().markers.some((marker) => marker.id === id)) return
    set((state) => ({
      ...recordMarkers(state),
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
    set({ playing: false, playbackRate: 1, playhead: prev.time, selectedMarkerId: prev.id, selectedClipId: null, selectedClipIds: [] })
  },

  jumpToEditPoint: (direction) => {
    const { clips, markers, playhead, seekLimit } = get()
    const target = nextEditPoint(playhead, clips, markers, direction)
    if (target === null) return
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(target, 0, seekLimit()),
      selectedMarkerId: null,
      selectedClipId: null,
      selectedClipIds: [],
    })
  },

  jumpToNextMarker: () => {
    const { markers, playhead, seekLimit } = get()
    const next = [...markers]
      .sort((a, b) => a.time - b.time)
      .find((marker) => marker.time > playhead + 0.01)
    if (!next) return
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(next.time, 0, seekLimit()),
      selectedMarkerId: next.id,
      selectedClipId: null,
      selectedClipIds: [],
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
      // Importing also adds each file to the timeline, and the message says so:
      // the new clip is easy to miss in the Media Bin (#315).
      const count = imported.length
      set({
        statusMessage: count === 1
          ? 'Imported 1 file and added it to the timeline'
          : `Imported ${count} files and added them to the timeline`,
      })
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
      selectedClipIds: [clip.id],
      selectedMarkerId: null,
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
      selectedClipIds: [clip.id],
      selectedMarkerId: null,
    }))
    get().persist()
  },

  updateClip: (id, patch, session) => {
    set((state) => {
      let fadeMessage: string | null = null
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
          next.volume = Number.isFinite(patch.volume) ? clampClipVolume(patch.volume) : clip.volume
        }
        if (patch.channels !== undefined) {
          next.channels = isChannelMode(patch.channels) ? patch.channels : clip.channels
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
        const touchesFade =
          patch.fadeIn !== undefined ||
          patch.fadeOut !== undefined ||
          clip.fadeIn !== undefined ||
          clip.fadeOut !== undefined
        if (supportsVisualFade(clip.kind) && touchesFade) {
          if (patch.fadeIn !== undefined) next.fadeInRange = undefined
          if (patch.fadeOut !== undefined) next.fadeOutRange = undefined
          const prevIn = clip.fadeIn ?? 0
          const prevOut = clip.fadeOut ?? 0
          if (patch.fadeIn !== undefined && patch.fadeOut === undefined) {
            const nextIn = clampFadeDuration(
              Number.isFinite(patch.fadeIn) ? patch.fadeIn : prevIn,
              next.duration,
            )
            next.fadeIn = nextIn
            next.fadeOut = clampFadeDuration(prevOut, next.duration - nextIn)
          } else if (patch.fadeOut !== undefined && patch.fadeIn === undefined) {
            const nextOut = clampFadeDuration(
              Number.isFinite(patch.fadeOut) ? patch.fadeOut : prevOut,
              next.duration,
            )
            next.fadeOut = nextOut
            next.fadeIn = clampFadeDuration(prevIn, next.duration - nextOut)
          } else {
            const rawIn =
              patch.fadeIn !== undefined && Number.isFinite(patch.fadeIn) ? patch.fadeIn : prevIn
            const rawOut =
              patch.fadeOut !== undefined && Number.isFinite(patch.fadeOut) ? patch.fadeOut : prevOut
            const clamped = clampFades(rawIn, rawOut, next.duration)
            next.fadeIn = clamped.fadeIn
            next.fadeOut = clamped.fadeOut
          }
          if (patch.fadeIn !== undefined || patch.fadeOut !== undefined) {
            const appliedIn = next.fadeIn ?? 0
            const appliedOut = next.fadeOut ?? 0
            const requestedIn = patch.fadeIn
            const requestedOut = patch.fadeOut
            const inClamped = requestedIn !== undefined && (!Number.isFinite(requestedIn) || requestedIn !== appliedIn)
            const outClamped = requestedOut !== undefined && (!Number.isFinite(requestedOut) || requestedOut !== appliedOut)
            const otherFadeChanged =
              (requestedIn !== undefined && requestedOut === undefined && (clip.fadeOut ?? 0) !== appliedOut) ||
              (requestedOut !== undefined && requestedIn === undefined && (clip.fadeIn ?? 0) !== appliedIn)
            if (inClamped || outClamped || otherFadeChanged) {
              if (otherFadeChanged || (inClamped && outClamped) || (requestedIn !== undefined && requestedOut !== undefined)) {
                fadeMessage = `Fades limited to ${appliedIn.toFixed(2)} s in and ${appliedOut.toFixed(2)} s out`
              } else if (requestedIn !== undefined) {
                fadeMessage = `Fade in limited to ${appliedIn.toFixed(2)} s`
              } else {
                fadeMessage = `Fade out limited to ${appliedOut.toFixed(2)} s`
              }
            }
          }
        } else if (!supportsVisualFade(clip.kind)) {
          next.fadeIn = clip.fadeIn
          next.fadeOut = clip.fadeOut
        }
        const changed = (Object.keys(next) as (keyof TimelineClip)[]).some((key) => {
          if (key === 'fadeIn' || key === 'fadeOut') {
            return (next[key] ?? 0) !== (clip[key] ?? 0)
          }
          return next[key] !== clip[key]
        })
        return changed ? next : clip
      })
      if (clips.every((clip, index) => clip === state.clips[index])) {
        return fadeMessage ? { statusMessage: fadeMessage } : state
      }
      const grouped = Boolean(
        session && activeClipEdit?.session === session && activeClipEdit.clipId === id,
      )
      const next = {
        ...applyClipEdit(state, clips),
        past: grouped ? state.past : appendHistory(state.past, cloneClips(state.clips)),
        future: grouped ? state.future : [],
        ...(fadeMessage ? { statusMessage: fadeMessage } : {}),
      }
      activeClipEdit = session ? { session, clipId: id } : null
      return next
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

  moveClips: (updates) => {
    const byId = new Map(updates.map((u) => [u.id, Math.max(0, snapTime(u.start))]))
    set((state) => {
      const clips = state.clips.map((clip) => {
        const nextStart = byId.get(clip.id)
        return nextStart === undefined ? clip : { ...clip, start: nextStart }
      })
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
          const nextDuration = clip.duration - delta
          const fades =
            supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
              ? clampFades(clip.fadeIn, clip.fadeOut, nextDuration)
              : undefined
          return {
            ...clip,
            start: nextStart,
            trimIn: clip.trimIn + delta,
            duration: nextDuration,
            ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
          }
        }

        const nextEnd = clamp(snappedTime, clip.start + MIN_CLIP_DURATION, clip.start + (sourceDuration - clip.trimIn))
        const duration = nextEnd - clip.start
        const fades =
          supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
            ? clampFades(clip.fadeIn, clip.fadeOut, duration)
            : undefined
        return {
          ...clip,
          duration,
          trimOut: clip.trimIn + duration,
          ...(fades ? { fadeIn: fades.fadeIn, fadeOut: fades.fadeOut } : {}),
        }
      })
      return applyClipEdit(state, clips)
    })
  },

  setClipFade: (id, edge, seconds) => {
    set((state) => {
      const clips = state.clips.map((clip) => {
        if (clip.id !== id || !supportsVisualFade(clip.kind)) return clip
        const prevIn = clip.fadeIn ?? 0
        const prevOut = clip.fadeOut ?? 0
        if (edge === 'in') {
          const nextIn = clampFadeDuration(seconds, Math.max(0, clip.duration - prevOut))
          if (nextIn === prevIn && clip.fadeIn !== undefined) return clip
          return { ...clip, fadeInRange: undefined, fadeIn: nextIn }
        }
        const nextOut = clampFadeDuration(seconds, Math.max(0, clip.duration - prevIn))
        if (nextOut === prevOut && clip.fadeOut !== undefined) return clip
        return { ...clip, fadeOutRange: undefined, fadeOut: nextOut }
      })
      return { clips }
    })
  },

  toggleTrackMute: (id) => {
    const state = get()
    const tracks = state.tracks.map((track) =>
      track.id === id ? { ...track, muted: !track.muted } : track,
    )
    set({
      tracks,
      past: appendHistory(state.past, { tracks: state.tracks.map((track) => ({ ...track })) }),
      future: [],
    })
    get().persist()
  },

  toggleTrackSolo: (id, exclusive = false) => {
    const state = get()
    const tracks = state.tracks.map((track) => {
      if (exclusive) return { ...track, solo: track.id === id }
      return track.id === id ? { ...track, solo: !track.solo } : track
    })
    set({
      tracks,
      past: appendHistory(state.past, { tracks: state.tracks.map((track) => ({ ...track })) }),
      future: [],
    })
    get().persist()
  },

  setClipLabelColor: (hex) => {
    set((state) => {
      const selected = state.selectedClipIds.length
        ? state.selectedClipIds
        : state.selectedClipId
          ? [state.selectedClipId]
          : []
      if (selected.length === 0) return state
      const targets = new Set(selected)
      const clips = state.clips.map((clip) => {
        if (!targets.has(clip.id)) return clip
        if (hex === null) {
          if (clip.labelColor === undefined) return clip
          const { labelColor: _cleared, ...rest } = clip
          return rest
        }
        if (clip.labelColor === hex) return clip
        return { ...clip, labelColor: hex }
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
    const hasFades =
      supportsVisualFade(clip.kind) && (clip.fadeIn !== undefined || clip.fadeOut !== undefined)
    const rightDuration = clip.duration - offset
    const left: TimelineClip = {
      ...clip,
      duration: offset,
      trimOut: clip.trimIn + offset,
      ...(hasFades
        ? sliceFades(clip, 0, offset)
        : {}),
    }
    const right: TimelineClip = {
      ...clip,
      id: createId('clip'),
      start: playhead,
      duration: rightDuration,
      trimIn: clip.trimIn + offset,
      ...(hasFades
        ? sliceFades(clip, offset, clip.duration)
        : {}),
    }
    set((state) => ({
      past: appendHistory(state.past, { clips: cloneClips(state.clips), fromId: right.id, toId: clip.id }),
      future: [],
      clips: clips.flatMap((item) => (item.id === clip.id ? [left, right] : [item])),
      selectedClipId: right.id,
      selectedClipIds: [right.id],
      selectedMarkerId: null,
      statusMessage: 'Clip split at playhead',
    }))
    get().persist()
  },

  deleteSelected: () => {
    const { selectedClipId, selectedClipIds, clips } = get()
    const ids = new Set(
      selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [],
    )
    if (ids.size === 0) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      ...applyClipEdit(state, clips.filter((clip) => !ids.has(clip.id))),
      selectedClipId: null,
      selectedClipIds: [],
    }))
    get().persist()
  },

  copySelected: () => {
    const { selectedClipId, selectedClipIds, clips } = get()
    const ids = new Set(
      selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [],
    )
    if (ids.size === 0) return
    const selected = clips
      .filter((clip) => ids.has(clip.id))
      .sort((a, b) => a.start - b.start)
    if (selected.length === 0) return
    set({
      clipboard: cloneClips(selected),
      statusMessage: `Copied ${selected.length} clip${selected.length === 1 ? '' : 's'}`,
    })
  },

  pasteClipboard: () => {
    const { clipboard, playhead, clips } = get()
    if (clipboard.length === 0) return
    const minStart = Math.min(...clipboard.map((clip) => clip.start))
    const offset = playhead - minStart
    const pasted = clipboard.map((clip) => ({
      ...clip,
      id: createId('clip'),
      start: Math.max(0, snapTime(clip.start + offset)),
    }))
    const pastedIds = pasted.map((clip) => clip.id)
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: [...clips, ...pasted],
      selectedClipIds: pastedIds,
      selectedClipId: pastedIds[pastedIds.length - 1] ?? null,
      selectedMarkerId: null,
      statusMessage: `Pasted ${pasted.length} clip${pasted.length === 1 ? '' : 's'}`,
    }))
    get().persist()
  },

  duplicateSelected: () => {
    const { selectedClipId, selectedClipIds, clips } = get()
    const ids = new Set(
      selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [],
    )
    if (ids.size === 0) return
    const selected = clips
      .filter((clip) => ids.has(clip.id))
      .sort((a, b) => a.start - b.start)
    if (selected.length === 0) return
    const minStart = Math.min(...selected.map((clip) => clip.start))
    const maxEnd = Math.max(...selected.map((clip) => clipEnd(clip)))
    const offset = maxEnd - minStart
    const duplicated = selected.map((clip) => ({
      ...clip,
      id: createId('clip'),
      start: Math.max(0, snapTime(clip.start + offset)),
    }))
    const dupIds = duplicated.map((clip) => clip.id)
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: [...clips, ...duplicated],
      selectedClipIds: dupIds,
      selectedClipId: dupIds[dupIds.length - 1] ?? null,
      selectedMarkerId: null,
      statusMessage: `Duplicated ${duplicated.length} clip${duplicated.length === 1 ? '' : 's'}`,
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
    activeClipEdit = null
    const { past, clips, selectedClipId } = get()
    if (past.length === 0) return
    const previous = past[past.length - 1]
    const nextPast = past.slice(0, -1)
    if ('fromId' in previous) {
      set((state) => ({
        ...restoreSplit(state, previous),
        past: nextPast, future: [reverseSplit(previous, clips), ...state.future].slice(0, MAX_HISTORY),
        statusMessage: 'Undid split',
      }))
      get().persist()
      return
    }
    if ('markers' in previous) {
      const current = { markers: get().markers }
      set({
        ...restoreMarkers(get(), previous),
        past: nextPast, future: [current, ...get().future].slice(0, MAX_HISTORY),
        statusMessage: 'Undid marker edit',
      })
      get().persist()
      return
    }
    if ('tracks' in previous) {
      const current = { tracks: get().tracks.map((track) => ({ ...track })) }
      set({
        tracks: previous.tracks.map((track) => ({ ...track })),
        past: nextPast, future: [current, ...get().future].slice(0, MAX_HISTORY),
        statusMessage: 'Undid track mix',
      })
      get().persist()
      return
    }
    if (!Array.isArray(previous)) {
      const { width, height, future } = get()
      const current = { width, height }
      set({ ...previous, past: nextPast, future: [current, ...future].slice(0, MAX_HISTORY), statusMessage: 'Undid canvas resize' })
      get().persist()
      return
    }
    const restored = previous.length === clips.length + 1
      ? previous.find((clip, index) => clip.id !== clips[index]?.id)
      : undefined
    const nextPrimary = previous.some((clip) => clip.id === selectedClipId)
      ? selectedClipId
      : restored?.id ?? null
    set((state) => ({
      ...applyClipEdit(state, cloneClips(previous)),
      past: nextPast,
      future: [cloneClips(clips), ...state.future].slice(0, MAX_HISTORY),
      selectedClipId: nextPrimary,
      selectedClipIds: nextPrimary ? [nextPrimary] : [],
      statusMessage: 'Undid last edit',
    }))
    get().persist()
  },

  redo: () => {
    activeClipEdit = null
    const { future, clips, selectedClipId } = get()
    if (future.length === 0) return
    const [next, ...rest] = future
    if ('fromId' in next) {
      set((state) => ({
        ...restoreSplit(state, next),
        past: appendHistory(state.past, reverseSplit(next, clips)), future: rest,
        statusMessage: 'Redid split',
      }))
      get().persist()
      return
    }
    if ('markers' in next) {
      const current = { markers: get().markers }
      set({
        ...restoreMarkers(get(), next),
        past: appendHistory(get().past, current), future: rest,
        statusMessage: 'Redid marker edit',
      })
      get().persist()
      return
    }
    if ('tracks' in next) {
      const current = { tracks: get().tracks.map((track) => ({ ...track })) }
      set({
        tracks: next.tracks.map((track) => ({ ...track })),
        past: appendHistory(get().past, current), future: rest,
        statusMessage: 'Redid track mix',
      })
      get().persist()
      return
    }
    if (!Array.isArray(next)) {
      const { width, height, past } = get()
      const current = { width, height }
      set({ ...next, past: appendHistory(past, current), future: rest, statusMessage: 'Redid canvas resize' })
      get().persist()
      return
    }
    const nextPrimary = next.some((clip) => clip.id === selectedClipId) ? selectedClipId : null
    set((state) => ({
      ...applyClipEdit(state, cloneClips(next)),
      past: appendHistory(state.past, cloneClips(clips)),
      future: rest,
      selectedClipId: nextPrimary,
      selectedClipIds: nextPrimary ? [nextPrimary] : [],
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
        selectedClipIds: clips[0] ? [clips[0].id] : [],
        selectedMarkerId: null,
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

  resetProjectKeepMedia: async () => {
    mediaRuntime.dispose()
    clearProjectSnapshot()
    set({
      projectName: 'Untitled project',
      clips: [],
      markers: [],
      past: [],
      future: [],
      tracks: DEFAULT_TRACKS,
      selectedClipId: null,
      selectedClipIds: [],
      selectedMarkerId: null,
      clipboard: [],
      playhead: 0,
      playing: false,
    })
    get().persist()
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
      selectedClipIds: [],
      selectedMarkerId: null,
      clipboard: [],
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
    const history = loadProjectHistory(assets.map((asset) => asset.id))
    set({
      projectName: snapshot.projectName,
      width: snapshot.width,
      height: snapshot.height,
      assets,
      clips: snapshot.clips.filter((clip) => !clip.assetId || assets.some((asset) => asset.id === clip.assetId) || clip.kind === 'generated' || clip.kind === 'text'),
      markers: snapshot.markers ?? [],
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      past: history?.past ?? [],
      future: history?.future ?? [],
      pxPerSecond: snapshot.pxPerSecond
        ? clamp(snapshot.pxPerSecond, 1, maxTimelineZoom())
        : DEFAULT_PX_PER_SECOND,
      zoomMode: snapshot.zoomMode ?? 'initial',
      timelineScrollLeft: snapshot.timelineScrollLeft ?? 0,
      hydrated: true,
      statusMessage: assets.length > 0 || snapshot.clips.length > 0 ? 'Restored local project' : null,
    })
  },

  persist: () => {
    const snapshot = snapshotFromState(get())
    const saved = saveProjectSnapshot(snapshot)
    if (saved) {
      saveProjectHistory(historyFromState(get()))
      void writeRecoverySnapshot(snapshot)
    }
    set({ saveFailed: !saved })
  },

  restoreSnapshot: async (snapshot) => {
    const assets = await rehydrateAssets(snapshot.assets)
    set({
      projectName: snapshot.projectName,
      width: snapshot.width,
      height: snapshot.height,
      assets,
      clips: snapshot.clips.filter((clip) => !clip.assetId || assets.some((asset) => asset.id === clip.assetId) || clip.kind === 'generated' || clip.kind === 'text'),
      markers: snapshot.markers ?? [],
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      pxPerSecond: snapshot.pxPerSecond ?? get().pxPerSecond,
      zoomMode: snapshot.zoomMode ?? get().zoomMode,
      selectedClipId: null,
      selectedClipIds: [],
      selectedMarkerId: null,
      statusMessage: 'Restored recovery snapshot',
    })
    get().persist()
  },

  setPxPerSecond: (value, minimum = 20) => {
    set({ pxPerSecond: clamp(value, minimum, maxTimelineZoom()) })
    get().persist()
  },
  setZoomMode: (zoomMode) => {
    if (get().zoomMode === zoomMode) return
    set({ zoomMode })
    get().persist()
  },
  setTimelineScrollLeft: (timelineScrollLeft) => {
    const next = Math.max(0, timelineScrollLeft)
    if (get().timelineScrollLeft === next) return
    set({ timelineScrollLeft: next })
    get().persist()
  },

  setBusyLabel: (busyLabel) => set({ busyLabel }),
  setExportProgress: (exportProgress) => set({ exportProgress }),
  setStatusMessage: (statusMessage) => set({ statusMessage }),
}))
