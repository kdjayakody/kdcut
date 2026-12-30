import { create } from 'zustand'
import { createId } from '../lib/ids'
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
import { copyClipAttributes, type ClipAttributes } from '../lib/clipAttrs'
import { normalizeClipTimes, normalizeFrameRate, snapToFrame } from '../lib/frames'
import { clamp, snapTime } from '../lib/time'
import { generateToneWav } from '../lib/wav'
import { clearMediaBlobs, deleteMediaBlob, loadMediaBlob, saveMediaBlob } from '../lib/mediaStore'
import { migrateIdbMediaToOpfs } from '../lib/mediaStore'
import { importWouldExceedQuota, persistAlreadyAsked, quotaErrorMessage, requestPersistentStorage } from '../lib/storageQuota'
import { unusedAssets } from '../lib/unusedMedia'
import {
  currentProjectId,
  loadCatalog,
  migrateLegacyProject,
  removeProjectRecord,
  setCurrentProjectId,
  upsertProject,
} from '../lib/projectCatalog'
import { exportProjectPackage, folderApiAvailable, importProjectPackage, readProjectFolder, saveDirectoryHandle, writeProjectFolder, ensureDirectoryPermission, loadDirectoryHandle } from '../lib/projectPackage'
import { downloadBlob } from '../lib/exportTimeline'
import { exportEdl, exportOtio, importEdl, importOtio, summarizeUnsupported } from '../lib/otio'
import { listTemplates, saveTemplate, templateFromSnapshot } from '../lib/templates'
import { applyEngineCommand, queryEngine } from '../engine/core'
import { pruneTransitions } from '../lib/transitions'
import type { TimelineTransition } from '../types'
import type { TimelineState } from '../engine/protocol'
import { mediaRuntime } from '../engine/runtime'
import {
  DEFAULT_FRAME_RATE,
  DEFAULT_FREEZE_DURATION,
  DEFAULT_IMAGE_DURATION,
  MIN_CLIP_DURATION,
  PROJECT_HEIGHT,
  PROJECT_WIDTH,
  type MediaAsset,
  type MediaFolder,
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
type EditorEdit = {
  kind: 'editor'
  label: string
  clips: TimelineClip[]
  tracks: Track[]
  markers: TimelineMarker[]
  transitions: TimelineTransition[]
  playhead: number
  frameRate: number
  inPoint: number | null
  outPoint: number | null
  ripple: boolean
}
type HistoryEntry = SplitEdit | TimelineClip[] | { width: number; height: number } | MarkerEdit | TrackEdit | EditorEdit

function recordMarkers(state: EditorState, session?: symbol) {
  const last = state.past[state.past.length - 1]
  const grouped = Boolean(session && last && 'markers' in last && !('kind' in last) && last.session === session)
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

function engineState(state: {
  clips: TimelineClip[]
  tracks: Track[]
  markers: TimelineMarker[]
  transitions?: import('../types').TimelineTransition[]
  playhead: number
  frameRate?: number
  inPoint?: number | null
  outPoint?: number | null
}): TimelineState {
  return {
    clips: state.clips,
    tracks: state.tracks,
    markers: state.markers,
    transitions: state.transitions ?? [],
    playhead: state.playhead,
    frameRate: state.frameRate,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
  }
}

function editorSnapshot(state: EditorState, label: string): EditorEdit {
  return {
    kind: 'editor',
    label,
    clips: cloneClips(state.clips),
    tracks: state.tracks.map((track) => ({ ...track })),
    markers: state.markers.map((marker) => ({ ...marker })),
    transitions: (state.transitions ?? []).map((item) => ({ ...item })),
    playhead: state.playhead,
    frameRate: state.frameRate,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
    ripple: state.ripple,
  }
}

function sourceDurationFor(clip: TimelineClip, assets: MediaAsset[]): number | null {
  if (clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'generated') return null
  const asset = clip.assetId ? assets.find((item) => item.id === clip.assetId) : undefined
  return asset?.duration ?? clip.trimOut
}

interface EditorState {
  projectName: string
  width: number
  height: number
  assets: MediaAsset[]
  folders: MediaFolder[]
  projectId: string | null
  storageMode: 'browser' | 'folder'
  tracks: Track[]
  clips: TimelineClip[]
  clipboard: TimelineClip[]
  markers: TimelineMarker[]
  transitions: TimelineTransition[]
  frameRate: number
  inPoint: number | null
  outPoint: number | null
  ripple: boolean
  selectedTrackId: string | null
  tool: 'select' | 'blade' | 'slip' | 'slide' | 'roll'
  attributeClipboard: ClipAttributes | null
  sourceAssetId: string | null
  sourceIn: number
  sourceOut: number | null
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
  toggleTrackLock: (id: string) => void
  toggleTrackHide: (id: string) => void
  setTrackEffects: (id: string, patch: Pick<Track, 'eq' | 'compressor' | 'gain' | 'pan' | 'role' | 'duck'>) => void
  addTransition: (leftClipId: string, type: TimelineTransition['type'], duration?: number) => void
  updateTransition: (id: string, patch: Partial<TimelineTransition>) => void
  deleteTransition: (id: string) => void
  setClipKeyframes: (clipId: string, keyframes: TimelineClip['keyframes'] | null) => void
  addRecordedVoiceover: (asset: MediaAsset, start: number) => void
  addTrack: (kind: Track['kind']) => void
  removeTrack: (id: string) => void
  reorderTracks: (trackIds: string[]) => void
  selectTrack: (id: string | null) => void
  setRipple: (ripple: boolean) => void
  setTool: (tool: EditorState['tool']) => void
  setFrameRate: (frameRate: number) => void
  markIn: () => void
  markOut: () => void
  clearInOut: () => void
  setInOut: (inPoint: number | null, outPoint: number | null) => void
  rippleDeleteSelected: () => void
  closeGap: (trackId: string, time: number) => void
  splitClipAt: (clipId: string, time: number, allTracks?: boolean) => void
  slipClip: (id: string, delta: number) => void
  slideClip: (id: string, start: number) => void
  rollTrim: (leftClipId: string, rightClipId: string, time: number) => void
  detachAudio: (clipId?: string) => void
  restoreAudio: (clipId?: string) => void
  linkSelected: () => void
  unlinkSelected: () => void
  copyAttributes: () => void
  pasteAttributes: () => void
  reverseSelected: () => void
  freezeFrame: (image: { asset: MediaAsset; duration?: number }) => void
  insertAsset: (assetId: string, mode: 'insert' | 'overwrite' | 'append') => void
  setSourceMarks: (assetId: string, sourceIn: number, sourceOut: number | null) => void
  jumpHistory: (index: number) => void
  historyEntries: () => Array<{ index: number; label: string; current: boolean }>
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
  commitDeviceEdit: (label: string, next: {
    clips?: TimelineClip[]
    tracks?: Track[]
    markers?: TimelineMarker[]
    assets?: MediaAsset[]
    width?: number
    height?: number
  }) => void
  restoreSnapshot: (snapshot: ProjectSnapshot) => Promise<void>
  setPxPerSecond: (value: number, minimum?: number) => void
  setZoomMode: (mode: 'initial' | 'fit' | 'manual') => void
  setTimelineScrollLeft: (left: number) => void
  setBusyLabel: (label: string | null) => void
  setExportProgress: (progress: number | null) => void
  setStatusMessage: (message: string | null) => void
  createProject: (name?: string) => Promise<void>
  openProject: (id: string) => Promise<void>
  renameProject: (name: string) => void
  duplicateProject: () => Promise<void>
  deleteProject: (id: string) => Promise<void>
  exportPackage: () => Promise<void>
  importPackage: (file: File) => Promise<void>
  saveProjectToFolder: () => Promise<void>
  openProjectFromFolder: () => Promise<void>
  relinkAsset: (assetId: string, file: File) => Promise<void>
  relinkFromFolder: () => Promise<void>
  replaceClipMedia: (clipId: string, assetId: string) => Promise<void>
  addSelectedAssets: (assetIds: string[], atPlayhead?: boolean) => void
  createFolder: (name: string) => void
  renameFolder: (id: string, name: string) => void
  deleteFolder: (id: string) => void
  moveAssetToFolder: (assetId: string, folderId: string | null) => void
  removeUnusedMedia: () => Promise<void>
  exportTimelineOtio: () => void
  exportTimelineEdl: () => void
  importTimelineFile: (file: File) => Promise<void>
  applyTemplate: (templateId: string) => Promise<void>
  saveCurrentAsTemplate: (name: string) => void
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
    folders: state.folders,
    markers: state.markers,
    transitions: state.transitions,
    frameRate: state.frameRate,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
    ripple: state.ripple,
    pxPerSecond: state.pxPerSecond,
    zoomMode: state.zoomMode === 'fit' ? 'fit' : 'manual',
    timelineScrollLeft: state.timelineScrollLeft,
  }
}

function serializeHistoryEntry(entry: HistoryEntry): SavedHistoryEntry {
  if (Array.isArray(entry)) return cloneClips(entry)
  if ('kind' in entry && entry.kind === 'editor') {
    return {
      kind: 'editor',
      label: entry.label,
      clips: cloneClips(entry.clips),
      tracks: entry.tracks.map((track) => ({ ...track })),
      markers: entry.markers.map((marker) => ({ ...marker })),
      playhead: entry.playhead,
      frameRate: entry.frameRate,
      inPoint: entry.inPoint,
      outPoint: entry.outPoint,
      ripple: entry.ripple,
    }
  }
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

function applyClipEdit(state: EditorState, clips: TimelineClip[], transitions = state.transitions) {
  const end = timelineDuration(clips)
  const nextTransitions = pruneTransitions(transitions, clips)
  return state.playhead >= end
    ? { clips, transitions: nextTransitions, playhead: end, playing: false }
    : { clips, transitions: nextTransitions }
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
  folders: [],
  projectId: null,
  storageMode: 'browser',
  tracks: DEFAULT_TRACKS,
  clips: [],
  clipboard: [],
  markers: [],
  transitions: [],
  frameRate: DEFAULT_FRAME_RATE,
  inPoint: null,
  outPoint: null,
  ripple: false,
  selectedTrackId: VIDEO_TRACK_ID,
  tool: 'select',
  attributeClipboard: null,
  sourceAssetId: null,
  sourceIn: 0,
  sourceOut: null,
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

  duration: () => {
    const result = queryEngine(engineState(get()), { v: 1, type: 'Duration' })
    return result.ok && 'duration' in result && typeof result.duration === 'number'
      ? result.duration
      : timelineDuration(get().clips)
  },

  seekLimit: () => {
    const result = queryEngine(engineState(get()), { v: 1, type: 'Duration' })
    return result.ok && 'seekLimit' in result && typeof result.seekLimit === 'number'
      ? result.seekLimit
      : seekLimit(get().clips, get().markers)
  },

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
    const frameDuration = 1 / get().frameRate
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(snapToFrame(playhead + frames * frameDuration, get().frameRate), 0, seekLimit()),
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
    const linked = clips.find((clip) => clip.id === id)?.linkGroupId
    const ids = linked ? clips.filter((clip) => clip.linkGroupId === linked).map((clip) => clip.id) : [id]
    set({ selectedClipId: id, selectedClipIds: ids, selectedMarkerId: null })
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
    const added = applyEngineCommand(engineState(get()), { v: 1, type: 'AddMarker', marker })
    if (!added.ok) return
    set((state) => ({
      ...recordMarkers(state),
      markers: added.timeline.markers,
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
    const updated = applyEngineCommand(engineState(state), { v: 1, type: 'UpdateMarker', id, patch })
    if (!updated.ok) return
    set({
      ...recordMarkers(state, session),
      markers: updated.timeline.markers,
    })
    get().persist()
  },

  moveMarker: (id, time) => get().updateMarker(id, { time }),

  deleteMarker: (id) => {
    if (!get().markers.some((marker) => marker.id === id)) return
    const deleted = applyEngineCommand(engineState(get()), { v: 1, type: 'DeleteMarker', id })
    if (!deleted.ok) return
    set((state) => ({
      ...recordMarkers(state),
      markers: deleted.timeline.markers,
      selectedMarkerId: state.selectedMarkerId === id ? null : state.selectedMarkerId,
    }))
    get().persist()
  },

  jumpToPrevMarker: () => {
    const { markers, playhead, selectedClipId, selectedClipIds } = get()
    const prev = [...markers]
      .sort((a, b) => a.time - b.time)
      .reverse()
      .find((marker) => marker.time < playhead - 0.01)
    if (!prev) return
    set({
      playing: false,
      playbackRate: 1,
      playhead: prev.time,
      selectedMarkerId: selectedClipId || selectedClipIds.length ? null : prev.id,
    })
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
    })
  },

  jumpToNextMarker: () => {
    const { markers, playhead, seekLimit, selectedClipId, selectedClipIds } = get()
    const next = [...markers]
      .sort((a, b) => a.time - b.time)
      .find((marker) => marker.time > playhead + 0.01)
    if (!next) return
    set({
      playing: false,
      playbackRate: 1,
      playhead: clamp(next.time, 0, seekLimit()),
      selectedMarkerId: selectedClipId || selectedClipIds.length ? null : next.id,
    })
  },


  importFiles: async (files) => {
    if (get().busyLabel) return
    const list = Array.from(files)
    if (list.length === 0) return
    const extra = list.reduce((sum, file) => sum + file.size, 0)
    const quotaWarning = await importWouldExceedQuota(extra)
    if (quotaWarning && !window.confirm(`${quotaWarning} Import anyway?`)) return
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
      const message = quotaErrorMessage(error) ?? (error instanceof Error ? error.message : 'Import failed')
      set({ statusMessage: message })
    } finally {
      set({ busyLabel: null })
      get().persist()
      if (!persistAlreadyAsked()) {
        const granted = await requestPersistentStorage()
        set({ statusMessage: granted ? 'Persistent storage granted' : get().statusMessage })
      }
    }
  },

  addAssetToTimeline: (assetId) => {
    const asset = get().assets.find((item) => item.id === assetId)
    if (!asset) return
    const selected = get().tracks.find((track) => track.id === get().selectedTrackId)
    const fallback = asset.kind === 'audio' ? AUDIO_TRACK_ID : VIDEO_TRACK_ID
    const trackId = selected && ((asset.kind === 'audio' && selected.kind === 'audio') || (asset.kind !== 'audio' && selected.kind === 'video'))
      ? selected.id
      : fallback
    const start = nextStartOnTrack(get().clips, trackId)
    const sourceIn = get().sourceAssetId === assetId ? get().sourceIn : 0
    const sourceOut = get().sourceAssetId === assetId && get().sourceOut != null ? get().sourceOut! : asset.duration
    const duration = asset.kind === 'image' ? DEFAULT_IMAGE_DURATION : Math.max(MIN_CLIP_DURATION, sourceOut - sourceIn)
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId,
      assetId: asset.id,
      kind: asset.kind,
      name: asset.name,
      start,
      duration,
      trimIn: asset.kind === 'image' ? 0 : sourceIn,
      trimOut: asset.kind === 'image' ? duration : sourceIn + duration,
      volume: 1,
      opacity: 1,
    }
    const added = applyEngineCommand(engineState(get()), { v: 1, type: 'AddClip', clip })
    if (!added.ok) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: added.timeline.clips,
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
    const added = applyEngineCommand(engineState(get()), { v: 1, type: 'AddClip', clip })
    if (!added.ok) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: added.timeline.clips,
      selectedClipId: clip.id,
      selectedClipIds: [clip.id],
      selectedMarkerId: null,
    }))
    get().persist()
  },

  updateClip: (id, patch, session) => {
    set((state) => {
      let fadeMessage: string | null = null
      const clip = state.clips.find((item) => item.id === id)
      if (!clip) return state
      const applied = applyEngineCommand(engineState(state), {
        v: 1,
        type: 'UpdateClip',
        clipId: id,
        patch,
        sourceDuration: sourceDurationFor(clip, state.assets),
      })
      if (!applied.ok) return state
      const nextClip = applied.timeline.clips.find((item) => item.id === id)
      if (nextClip && (patch.fadeIn !== undefined || patch.fadeOut !== undefined)) {
        const appliedIn = nextClip.fadeIn ?? 0
        const appliedOut = nextClip.fadeOut ?? 0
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
      const clips = applied.timeline.clips.map((item, index) => {
        const previous = state.clips[index]
        if (!previous || previous.id !== item.id) return item
        const changed = (Object.keys(item) as (keyof TimelineClip)[]).some((key) => {
          if (key === 'fadeIn' || key === 'fadeOut') {
            return (item[key] ?? 0) !== (previous[key] ?? 0)
          }
          return item[key] !== previous[key]
        })
        return changed ? item : previous
      })
      if (clips.every((item, index) => item === state.clips[index])) {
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
    const { markers, pxPerSecond, clips } = get()
    const snapped = snapToMarkerTime(start, markers, pxPerSecond)
    const clip = clips.find((item) => item.id === id)
    const linked = clip?.linkGroupId
      ? clips.filter((item) => item.linkGroupId === clip.linkGroupId)
      : clip ? [clip] : []
    const delta = clip ? snapped - clip.start : 0
    set((state) => {
      const moved = linked.length > 1
        ? applyEngineCommand(engineState(state), {
            v: 1,
            type: 'MoveClips',
            updates: linked.map((item) => ({ id: item.id, start: Math.max(0, item.start + delta) })),
          })
        : applyEngineCommand(engineState(state), {
            v: 1,
            type: 'MoveClip',
            clipId: id,
            start: Math.max(0, snapped),
          })
      return moved.ok ? applyClipEdit(state, moved.timeline.clips, moved.timeline.transitions) : state
    })
  },

  moveClips: (updates) => {
    set((state) => {
      const moved = applyEngineCommand(engineState(state), { v: 1, type: 'MoveClips', updates })
      return moved.ok ? applyClipEdit(state, moved.timeline.clips, moved.timeline.transitions) : state
    })
  },

  trimClip: (id, edge, time) => {
    const { markers, pxPerSecond } = get()
    const snappedTime = snapToMarkerTime(time, markers, pxPerSecond)
    set((state) => {
      const clip = state.clips.find((item) => item.id === id)
      if (!clip) return state
      const trimmed = applyEngineCommand(engineState(state), {
        v: 1,
        type: state.ripple ? 'RippleTrim' : 'TrimClip',
        clipId: id,
        edge,
        time: snappedTime,
        sourceDuration: sourceDurationFor(clip, state.assets),
      })
      return trimmed.ok ? applyClipEdit(state, trimmed.timeline.clips) : state
    })
  },

  setClipFade: (id, edge, seconds) => {
    set((state) => {
      const faded = applyEngineCommand(engineState(state), {
        v: 1,
        type: 'SetClipFade',
        clipId: id,
        edge,
        seconds,
      })
      return faded.ok ? { clips: faded.timeline.clips } : state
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

  toggleTrackLock: (id) => {
    const track = get().tracks.find((item) => item.id === id)
    if (!track) return
    const updated = applyEngineCommand(engineState(get()), {
      v: 1, type: 'UpdateTrack', trackId: id, patch: { locked: !track.locked },
    })
    if (!updated.ok) return
    set((state) => ({
      tracks: updated.timeline.tracks,
      past: appendHistory(state.past, editorSnapshot(state, track.locked ? 'Unlock track' : 'Lock track')),
      future: [],
    }))
    get().persist()
  },

  setTrackEffects: (id, patch) => {
    const updated = applyEngineCommand(engineState(get()), {
      v: 1, type: 'UpdateTrack', trackId: id, patch,
    })
    if (!updated.ok) return
    set((state) => ({
      tracks: updated.timeline.tracks,
      past: appendHistory(state.past, editorSnapshot(state, 'Track effects')),
      future: [],
    }))
    get().persist()
  },

  addTransition: (leftClipId, type, duration = 0.5) => {
    const left = get().clips.find((clip) => clip.id === leftClipId)
    if (!left) return
    const right = get().clips
      .filter((clip) => clip.trackId === left.trackId && clip.start >= left.start + left.duration - 1e-3)
      .sort((a, b) => a.start - b.start)[0]
    if (!right) {
      set({ statusMessage: 'Place two clips next to each other to add a transition.' })
      return
    }
    const added = applyEngineCommand(engineState(get()), {
      v: 1,
      type: 'AddTransition',
      transition: {
        id: createId('transition'),
        trackId: left.trackId,
        leftClipId: left.id,
        rightClipId: right.id,
        type,
        duration,
      },
    })
    if (!added.ok) {
      set({ statusMessage: added.error })
      return
    }
    set((state) => ({
      transitions: added.timeline.transitions ?? [],
      past: appendHistory(state.past, editorSnapshot(state, 'Add transition')),
      future: [],
      statusMessage: added.message,
    }))
    get().persist()
  },

  updateTransition: (id, patch) => {
    const updated = applyEngineCommand(engineState(get()), { v: 1, type: 'UpdateTransition', id, patch })
    if (!updated.ok) return
    set((state) => ({
      transitions: updated.timeline.transitions ?? [],
      past: appendHistory(state.past, editorSnapshot(state, 'Edit transition')),
      future: [],
    }))
    get().persist()
  },

  deleteTransition: (id) => {
    const deleted = applyEngineCommand(engineState(get()), { v: 1, type: 'DeleteTransition', id })
    if (!deleted.ok) return
    set((state) => ({
      transitions: deleted.timeline.transitions ?? [],
      past: appendHistory(state.past, editorSnapshot(state, 'Remove transition')),
      future: [],
    }))
    get().persist()
  },

  setClipKeyframes: (clipId, keyframes) => {
    const updated = applyEngineCommand(engineState(get()), { v: 1, type: 'SetClipKeyframes', clipId, keyframes: keyframes ?? null })
    if (!updated.ok) return
    set((state) => ({
      clips: updated.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Edit keyframes')),
      future: [],
    }))
    get().persist()
  },

  addRecordedVoiceover: (asset, start) => {
    const audioTrack = get().tracks.find((track) => track.kind === 'audio')
    if (!audioTrack) return
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId: audioTrack.id,
      assetId: asset.id,
      kind: 'audio',
      name: asset.name,
      start: Math.max(0, start),
      duration: asset.duration,
      trimIn: 0,
      trimOut: asset.duration,
      volume: 1,
      opacity: 1,
    }
    const added = applyEngineCommand(engineState(get()), { v: 1, type: 'AddClip', clip })
    if (!added.ok) return
    set((state) => ({
      assets: [...state.assets, asset],
      clips: added.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Record voiceover')),
      future: [],
      selectedClipId: clip.id,
      selectedClipIds: [clip.id],
      statusMessage: 'Voiceover added to the timeline',
    }))
    get().persist()
  },

  toggleTrackHide: (id) => {
    const track = get().tracks.find((item) => item.id === id)
    if (!track) return
    const updated = applyEngineCommand(engineState(get()), {
      v: 1, type: 'UpdateTrack', trackId: id, patch: { hidden: !track.hidden },
    })
    if (!updated.ok) return
    set((state) => ({
      tracks: updated.timeline.tracks,
      past: appendHistory(state.past, editorSnapshot(state, track.hidden ? 'Show track' : 'Hide track')),
      future: [],
    }))
    get().persist()
  },

  addTrack: (kind) => {
    const count = get().tracks.filter((track) => track.kind === kind).length + 1
    const name = kind === 'video' ? `V${count}  Video / Image` : kind === 'text' ? `T${count}  Text Overlay` : `A${count}  Audio`
    const track: Track = { id: createId('track'), kind, name }
    const added = applyEngineCommand(engineState(get()), { v: 1, type: 'AddTrack', track })
    if (!added.ok) {
      set({ statusMessage: added.error })
      return
    }
    set((state) => ({
      tracks: added.timeline.tracks,
      selectedTrackId: track.id,
      past: appendHistory(state.past, editorSnapshot(state, `Add ${name}`)),
      future: [],
      statusMessage: added.message,
    }))
    get().persist()
  },

  removeTrack: (id) => {
    const removed = applyEngineCommand(engineState(get()), { v: 1, type: 'RemoveTrack', trackId: id })
    if (!removed.ok) {
      set({ statusMessage: removed.error })
      return
    }
    set((state) => ({
      tracks: removed.timeline.tracks,
      selectedTrackId: state.selectedTrackId === id ? removed.timeline.tracks[0]?.id ?? null : state.selectedTrackId,
      past: appendHistory(state.past, editorSnapshot(state, 'Remove track')),
      future: [],
      statusMessage: removed.message,
    }))
    get().persist()
  },

  reorderTracks: (trackIds) => {
    const moved = applyEngineCommand(engineState(get()), { v: 1, type: 'ReorderTracks', trackIds })
    if (!moved.ok) return
    set((state) => ({
      tracks: moved.timeline.tracks,
      past: appendHistory(state.past, editorSnapshot(state, 'Reorder tracks')),
      future: [],
    }))
    get().persist()
  },

  selectTrack: (id) => set({ selectedTrackId: id }),
  setRipple: (ripple) => set({ ripple }),
  setTool: (tool) => set({ tool }),

  setFrameRate: (frameRate) => {
    const updated = applyEngineCommand(engineState(get()), { v: 1, type: 'SetFrameRate', frameRate })
    if (!updated.ok) return
    set((state) => ({
      clips: updated.timeline.clips,
      playhead: updated.timeline.playhead,
      frameRate: updated.timeline.frameRate ?? state.frameRate,
      inPoint: updated.timeline.inPoint ?? null,
      outPoint: updated.timeline.outPoint ?? null,
      past: appendHistory(state.past, editorSnapshot(state, 'Change frame rate')),
      future: [],
      statusMessage: updated.message,
    }))
    get().persist()
  },

  markIn: () => get().setInOut(get().playhead, get().outPoint),
  markOut: () => get().setInOut(get().inPoint, get().playhead),
  clearInOut: () => {
    const cleared = applyEngineCommand(engineState(get()), { v: 1, type: 'ClearInOut' })
    if (!cleared.ok) return
    set((state) => ({
      inPoint: null,
      outPoint: null,
      past: appendHistory(state.past, editorSnapshot(state, 'Clear in/out')),
      future: [],
    }))
    get().persist()
  },
  setInOut: (inPoint, outPoint) => {
    const updated = applyEngineCommand(engineState(get()), { v: 1, type: 'SetInOut', inPoint, outPoint })
    if (!updated.ok) {
      set({ statusMessage: updated.error })
      return
    }
    set((state) => ({
      inPoint: updated.timeline.inPoint ?? null,
      outPoint: updated.timeline.outPoint ?? null,
      past: appendHistory(state.past, editorSnapshot(state, 'Set in/out')),
      future: [],
    }))
    get().persist()
  },

  rippleDeleteSelected: () => {
    const ids = get().selectedClipIds.length ? get().selectedClipIds : get().selectedClipId ? [get().selectedClipId!] : []
    if (ids.length === 0) return
    const deleted = applyEngineCommand(engineState(get()), { v: 1, type: 'RippleDelete', ids })
    if (!deleted.ok) {
      set({ statusMessage: deleted.error })
      return
    }
    set((state) => ({
      ...applyClipEdit(state, deleted.timeline.clips),
      past: appendHistory(state.past, editorSnapshot(state, 'Ripple delete')),
      future: [],
      selectedClipId: null,
      selectedClipIds: [],
    }))
    get().persist()
  },

  closeGap: (trackId, time) => {
    const closed = applyEngineCommand(engineState(get()), { v: 1, type: 'CloseGap', trackId, time })
    if (!closed.ok) {
      set({ statusMessage: closed.error })
      return
    }
    set((state) => ({
      clips: closed.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Close gap')),
      future: [],
      statusMessage: closed.message,
    }))
    get().persist()
  },

  splitClipAt: (clipId, time, allTracks = false) => {
    const targets = allTracks
      ? get().clips.filter((clip) => time > clip.start && time < clip.start + clip.duration)
      : get().clips.filter((clip) => clip.id === clipId)
    if (targets.length === 0) return
    let clips = get().clips
    const before = editorSnapshot(get(), allTracks ? 'Split all tracks' : 'Blade split')
    for (const clip of targets) {
      const rightId = createId('clip')
      const split = applyEngineCommand({ ...engineState(get()), clips }, {
        v: 1, type: 'SplitClip', clipId: clip.id, playhead: time, newClipId: rightId,
      })
      if (!split.ok) {
        set({ statusMessage: split.error })
        return
      }
      clips = split.timeline.clips
    }
    set({
      clips,
      past: appendHistory(get().past, before),
      future: [],
      selectedClipId: targets[0]?.id ?? null,
      selectedClipIds: targets.map((clip) => clip.id),
      statusMessage: 'Clip split',
    })
    get().persist()
  },

  slipClip: (id, delta) => {
    const clip = get().clips.find((item) => item.id === id)
    if (!clip) return
    const slipped = applyEngineCommand(engineState(get()), {
      v: 1, type: 'SlipClip', clipId: id, delta, sourceDuration: sourceDurationFor(clip, get().assets),
    })
    if (slipped.ok) set({ clips: slipped.timeline.clips })
  },

  slideClip: (id, start) => {
    const sourceDurations: Record<string, number | null> = {}
    for (const clip of get().clips) sourceDurations[clip.id] = sourceDurationFor(clip, get().assets)
    const slid = applyEngineCommand(engineState(get()), { v: 1, type: 'SlideClip', clipId: id, start, sourceDurations })
    if (!slid.ok) {
      set({ statusMessage: slid.error })
      return
    }
    set({ clips: slid.timeline.clips })
  },

  rollTrim: (leftClipId, rightClipId, time) => {
    const sourceDurations: Record<string, number | null> = {}
    for (const clip of get().clips) sourceDurations[clip.id] = sourceDurationFor(clip, get().assets)
    const rolled = applyEngineCommand(engineState(get()), {
      v: 1, type: 'RollTrim', leftClipId, rightClipId, time, sourceDurations,
    })
    if (!rolled.ok) {
      set({ statusMessage: rolled.error })
      return
    }
    set({ clips: rolled.timeline.clips })
  },

  detachAudio: (clipId) => {
    const id = clipId ?? get().selectedClipId
    const clip = get().clips.find((item) => item.id === id)
    if (!clip) return
    const audioTrack = get().tracks.find((track) => track.kind === 'audio')
    if (!audioTrack) return
    const audioClip: TimelineClip = {
      ...clip,
      id: createId('clip'),
      trackId: audioTrack.id,
      kind: 'audio',
      name: `${clip.name} audio`,
      opacity: 1,
    }
    const detached = applyEngineCommand(engineState(get()), {
      v: 1, type: 'DetachAudio', clipId: clip.id, audioClip, linkGroupId: createId('link'),
    })
    if (!detached.ok) {
      set({ statusMessage: detached.error })
      return
    }
    set((state) => ({
      clips: detached.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Detach audio')),
      future: [],
      statusMessage: detached.message,
    }))
    get().persist()
  },

  restoreAudio: (clipId) => {
    const id = clipId ?? get().selectedClipId
    if (!id) return
    const restored = applyEngineCommand(engineState(get()), { v: 1, type: 'RestoreAudio', clipId: id })
    if (!restored.ok) {
      set({ statusMessage: restored.error })
      return
    }
    set((state) => ({
      clips: restored.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Restore audio')),
      future: [],
      statusMessage: restored.message,
    }))
    get().persist()
  },

  linkSelected: () => {
    const ids = get().selectedClipIds
    const linked = applyEngineCommand(engineState(get()), { v: 1, type: 'LinkClips', ids, linkGroupId: createId('link') })
    if (!linked.ok) {
      set({ statusMessage: linked.error })
      return
    }
    set((state) => ({
      clips: linked.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Link clips')),
      future: [],
    }))
    get().persist()
  },

  unlinkSelected: () => {
    const ids = get().selectedClipIds.length ? get().selectedClipIds : get().selectedClipId ? [get().selectedClipId!] : []
    const unlinked = applyEngineCommand(engineState(get()), { v: 1, type: 'UnlinkClips', ids })
    if (!unlinked.ok) return
    set((state) => ({
      clips: unlinked.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Unlink clips')),
      future: [],
    }))
    get().persist()
  },

  copyAttributes: () => {
    const clip = get().clips.find((item) => item.id === get().selectedClipId)
    if (!clip) return
    set({ attributeClipboard: copyClipAttributes(clip), statusMessage: 'Copied clip attributes' })
  },

  pasteAttributes: () => {
    const attrs = get().attributeClipboard
    if (!attrs) return
    const ids = get().selectedClipIds.length ? get().selectedClipIds : get().selectedClipId ? [get().selectedClipId!] : []
    const pasted = applyEngineCommand(engineState(get()), { v: 1, type: 'PasteAttributes', ids, attributes: attrs })
    if (!pasted.ok) {
      set({ statusMessage: pasted.error })
      return
    }
    set((state) => ({
      clips: pasted.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Paste attributes')),
      future: [],
      statusMessage: pasted.message,
    }))
    get().persist()
  },

  reverseSelected: () => {
    const clip = get().clips.find((item) => item.id === get().selectedClipId)
    if (!clip) return
    const reversed = applyEngineCommand(engineState(get()), {
      v: 1, type: 'ReverseClip', clipId: clip.id, reversed: !clip.reversed,
    })
    if (!reversed.ok) {
      set({ statusMessage: reversed.error })
      return
    }
    set((state) => ({
      clips: reversed.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, clip.reversed ? 'Play forward' : 'Reverse clip')),
      future: [],
    }))
    get().persist()
  },

  freezeFrame: ({ asset, duration }) => {
    const trackId = get().tracks.find((track) => track.kind === 'video')?.id ?? VIDEO_TRACK_ID
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId,
      assetId: asset.id,
      kind: 'image',
      name: asset.name,
      start: get().playhead,
      duration: duration ?? DEFAULT_FREEZE_DURATION,
      trimIn: 0,
      trimOut: duration ?? DEFAULT_FREEZE_DURATION,
      volume: 1,
      opacity: 1,
    }
    const added = applyEngineCommand(engineState(get()), {
      v: 1, type: 'InsertClip', clip, newClipIds: [createId('clip')],
    })
    if (!added.ok) {
      set({ statusMessage: added.error })
      return
    }
    set((state) => ({
      assets: [...state.assets, asset],
      clips: added.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, 'Freeze frame')),
      future: [],
      selectedClipId: clip.id,
      selectedClipIds: [clip.id],
      statusMessage: 'Inserted freeze frame',
    }))
    get().persist()
  },

  insertAsset: (assetId, mode) => {
    const asset = get().assets.find((item) => item.id === assetId)
    if (!asset) return
    const selected = get().tracks.find((track) => track.id === get().selectedTrackId)
    const trackId = selected && ((asset.kind === 'audio' && selected.kind === 'audio') || (asset.kind !== 'audio' && selected.kind === 'video'))
      ? selected.id
      : asset.kind === 'audio' ? AUDIO_TRACK_ID : VIDEO_TRACK_ID
    const sourceIn = get().sourceAssetId === assetId ? get().sourceIn : 0
    const sourceOut = get().sourceAssetId === assetId && get().sourceOut != null ? get().sourceOut! : asset.duration
    const duration = asset.kind === 'image' ? DEFAULT_IMAGE_DURATION : Math.max(MIN_CLIP_DURATION, sourceOut - sourceIn)
    const clip: TimelineClip = {
      id: createId('clip'),
      trackId,
      assetId: asset.id,
      kind: asset.kind,
      name: asset.name,
      start: mode === 'append' ? 0 : get().playhead,
      duration,
      trimIn: asset.kind === 'image' ? 0 : sourceIn,
      trimOut: asset.kind === 'image' ? duration : sourceIn + duration,
      volume: 1,
      opacity: 1,
    }
    const command = mode === 'insert'
      ? { v: 1 as const, type: 'InsertClip' as const, clip, newClipIds: [createId('clip')] }
      : mode === 'overwrite'
        ? { v: 1 as const, type: 'OverwriteClip' as const, clip, newClipIds: [createId('clip'), createId('clip')] }
        : { v: 1 as const, type: 'AppendClip' as const, clip }
    const applied = applyEngineCommand(engineState(get()), command)
    if (!applied.ok) {
      set({ statusMessage: applied.error })
      return
    }
    set((state) => ({
      clips: applied.timeline.clips,
      past: appendHistory(state.past, editorSnapshot(state, mode === 'insert' ? 'Insert clip' : mode === 'overwrite' ? 'Overwrite clip' : 'Append clip')),
      future: [],
      selectedClipId: clip.id,
      selectedClipIds: [clip.id],
      statusMessage: applied.message,
    }))
    get().persist()
  },

  setSourceMarks: (assetId, sourceIn, sourceOut) => set({ sourceAssetId: assetId, sourceIn, sourceOut }),

  jumpHistory: (index) => {
    const { past, future } = get()
    if (index < 0 || index > past.length + future.length) return
    if (index <= past.length) {
      const steps = past.length - index
      for (let i = 0; i < steps; i += 1) get().undo()
    } else {
      const steps = index - past.length
      for (let i = 0; i < steps; i += 1) get().redo()
    }
  },

  historyEntries: () => {
    const { past, future } = get()
    const labelFor = (entry: HistoryEntry) => {
      if ('kind' in entry && entry.kind === 'editor') return entry.label
      if (Array.isArray(entry)) return 'Edit clips'
      if ('fromId' in entry) return 'Split clip'
      if ('markers' in entry) return 'Edit markers'
      if ('tracks' in entry) return 'Track mix'
      return 'Resize canvas'
    }
    return [
      ...past.map((entry, index) => ({ index, label: labelFor(entry), current: false })),
      { index: past.length, label: 'Current', current: true },
      ...future.map((entry, offset) => ({ index: past.length + offset + 1, label: labelFor(entry), current: false })),
    ]
  },

  setClipLabelColor: (hex) => {
    set((state) => {
      const selected = state.selectedClipIds.length
        ? state.selectedClipIds
        : state.selectedClipId
          ? [state.selectedClipId]
          : []
      if (selected.length === 0) return state
      const labeled = applyEngineCommand(engineState(state), {
        v: 1,
        type: 'SetClipLabelColor',
        ids: selected,
        color: hex,
      })
      if (!labeled.ok) return state
      const clips = labeled.timeline.clips
      if (clips.every((clip, index) => clip.labelColor === state.clips[index]?.labelColor)) return state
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
    const rightId = createId('clip')
    const split = applyEngineCommand(engineState(get()), {
      v: 1,
      type: 'SplitClip',
      clipId: clip.id,
      playhead,
      newClipId: rightId,
    })
    if (!split.ok) {
      set({ statusMessage: split.error })
      return
    }
    set((state) => ({
      past: appendHistory(state.past, { clips: cloneClips(state.clips), fromId: rightId, toId: clip.id }),
      future: [],
      clips: split.timeline.clips,
      selectedClipId: rightId,
      selectedClipIds: [rightId],
      selectedMarkerId: null,
      statusMessage: split.message ?? 'Clip split at playhead',
    }))
    get().persist()
  },

  deleteSelected: () => {
    if (get().ripple) {
      get().rippleDeleteSelected()
      return
    }
    const { selectedClipId, selectedClipIds } = get()
    const ids = new Set(
      selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [],
    )
    if (ids.size === 0) return
    const deleted = applyEngineCommand(engineState(get()), { v: 1, type: 'DeleteClips', ids: [...ids] })
    if (!deleted.ok) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      ...applyClipEdit(state, deleted.timeline.clips),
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
    const { clipboard, playhead } = get()
    if (clipboard.length === 0) return
    const minStart = Math.min(...clipboard.map((clip) => clip.start))
    const offset = playhead - minStart
    const pasted = clipboard.map((clip) => ({
      ...clip,
      id: createId('clip'),
      start: Math.max(0, snapTime(clip.start + offset)),
    }))
    const pastedIds = pasted.map((clip) => clip.id)
    const applied = applyEngineCommand(engineState(get()), { v: 1, type: 'PasteClips', clips: pasted })
    if (!applied.ok) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: applied.timeline.clips,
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
    const applied = applyEngineCommand(engineState(get()), { v: 1, type: 'DuplicateClips', clips: duplicated })
    if (!applied.ok) return
    set((state) => ({
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      clips: applied.timeline.clips,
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
    if ('kind' in previous && previous.kind === 'editor') {
      const current = editorSnapshot(get(), previous.label)
      set({
        clips: cloneClips(previous.clips),
        tracks: previous.tracks.map((track) => ({ ...track })),
        markers: previous.markers.map((marker) => ({ ...marker })),
        transitions: (previous.transitions ?? []).map((item) => ({ ...item })),
        playhead: previous.playhead,
        frameRate: previous.frameRate,
        inPoint: previous.inPoint,
        outPoint: previous.outPoint,
        ripple: previous.ripple,
        past: nextPast, future: [current, ...get().future].slice(0, MAX_HISTORY),
        selectedClipId: previous.clips.some((clip) => clip.id === get().selectedClipId) ? get().selectedClipId : previous.clips[0]?.id ?? null,
        selectedClipIds: previous.clips.some((clip) => clip.id === get().selectedClipId) && get().selectedClipId ? [get().selectedClipId!] : previous.clips[0] ? [previous.clips[0].id] : [],
        statusMessage: `Undid ${previous.label}`,
      })
      get().persist()
      return
    }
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
    if ('kind' in next && next.kind === 'editor') {
      const current = editorSnapshot(get(), next.label)
      set({
        clips: cloneClips(next.clips),
        tracks: next.tracks.map((track) => ({ ...track })),
        markers: next.markers.map((marker) => ({ ...marker })),
        transitions: (next.transitions ?? []).map((item) => ({ ...item })),
        playhead: next.playhead,
        frameRate: next.frameRate,
        inPoint: next.inPoint,
        outPoint: next.outPoint,
        ripple: next.ripple,
        past: appendHistory(get().past, current), future: rest,
        selectedClipId: next.clips.some((clip) => clip.id === get().selectedClipId) ? get().selectedClipId : null,
        selectedClipIds: next.clips.some((clip) => clip.id === get().selectedClipId) && get().selectedClipId ? [get().selectedClipId!] : [],
        statusMessage: `Redid ${next.label}`,
      })
      get().persist()
      return
    }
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

      await get().createProject('Sample project')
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
      transitions: [],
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
      transitions: [],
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
    await migrateIdbMediaToOpfs().catch(() => 0)
    migrateLegacyProject(() => createId('project'))
    const snapshot = loadProjectSnapshot()
    if (!snapshot) {
      set({ hydrated: true, projectId: currentProjectId() })
      return
    }
    const assets = await rehydrateAssets(snapshot.assets)
    const history = loadProjectHistory(assets.map((asset) => asset.id))
    const record = loadCatalog().find((item) => item.id === currentProjectId())
    set({
      projectName: snapshot.projectName,
      width: snapshot.width,
      height: snapshot.height,
      assets,
      folders: snapshot.folders ?? [],
      projectId: currentProjectId(),
      storageMode: record?.storage ?? 'browser',
      clips: snapshot.clips
        .filter((clip) => !clip.assetId || assets.some((asset) => asset.id === clip.assetId) || clip.kind === 'generated' || clip.kind === 'text')
        .map((clip) => normalizeClipTimes(clip, normalizeFrameRate(snapshot.frameRate))),
      markers: snapshot.markers ?? [],
      transitions: pruneTransitions(snapshot.transitions, snapshot.clips),
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      frameRate: normalizeFrameRate(snapshot.frameRate),
      inPoint: snapshot.inPoint ?? null,
      outPoint: snapshot.outPoint ?? null,
      ripple: snapshot.ripple ?? false,
      past: history?.past ?? [],
      future: history?.future ?? [],
      pxPerSecond: snapshot.pxPerSecond
        ? clamp(snapshot.pxPerSecond, 1, maxTimelineZoom())
        : DEFAULT_PX_PER_SECOND,
      zoomMode: snapshot.zoomMode ?? 'initial',
      timelineScrollLeft: snapshot.timelineScrollLeft ?? 0,
      hydrated: true,
      statusMessage: assets.some((asset) => asset.offline)
        ? 'Some media is offline. Relink the missing files.'
        : assets.length > 0 || snapshot.clips.length > 0 ? 'Restored local project' : null,
    })
  },

  commitDeviceEdit: (label, next) => {
    set((state) => ({
      clips: next.clips ?? state.clips,
      tracks: next.tracks ?? state.tracks,
      markers: next.markers ?? state.markers,
      assets: next.assets ?? state.assets,
      width: next.width ?? state.width,
      height: next.height ?? state.height,
      past: appendHistory(state.past, editorSnapshot(state, label)),
      future: [],
      statusMessage: label,
    }))
    get().persist()
  },

  persist: () => {
    const state = get()
    let projectId = state.projectId
    if (!projectId) {
      projectId = createId('project')
      setCurrentProjectId(projectId)
      set({ projectId })
    }
    const snapshot = snapshotFromState(get())
    const saved = saveProjectSnapshot(snapshot)
    if (saved) {
      saveProjectHistory(historyFromState(get()))
      void writeRecoverySnapshot(snapshot)
      upsertProject({
        id: projectId,
        name: snapshot.projectName,
        updatedAt: Date.now(),
        storage: get().storageMode,
      })
    }
    set({ saveFailed: !saved })
    if (get().storageMode === 'folder' && projectId) {
      void loadDirectoryHandle(projectId).then(async (handle) => {
        if (!handle) return
        if (!(await ensureDirectoryPermission(handle))) {
          set({ statusMessage: 'Allow folder access to keep saving this project to disk.' })
          return
        }
        await writeProjectFolder(handle, snapshotFromState(get()))
      }).catch(() => undefined)
    }
  },

  restoreSnapshot: async (snapshot) => {
    const assets = await rehydrateAssets(snapshot.assets)
    set({
      projectName: snapshot.projectName,
      width: snapshot.width,
      height: snapshot.height,
      assets,
      folders: snapshot.folders ?? [],
      clips: snapshot.clips.filter((clip) => !clip.assetId || assets.some((asset) => asset.id === clip.assetId) || clip.kind === 'generated' || clip.kind === 'text'),
      markers: snapshot.markers ?? [],
      transitions: pruneTransitions(snapshot.transitions, snapshot.clips),
      tracks: snapshot.tracks.length > 0 ? snapshot.tracks : DEFAULT_TRACKS,
      frameRate: normalizeFrameRate(snapshot.frameRate),
      inPoint: snapshot.inPoint ?? null,
      outPoint: snapshot.outPoint ?? null,
      ripple: snapshot.ripple ?? false,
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

  createProject: async (name = 'Untitled project') => {
    get().persist()
    const id = createId('project')
    setCurrentProjectId(id)
    mediaRuntime.dispose()
    for (const asset of get().assets) URL.revokeObjectURL(asset.objectUrl)
    set({
      projectId: id,
      projectName: name,
      width: PROJECT_WIDTH,
      height: PROJECT_HEIGHT,
      assets: [],
      folders: [],
      clips: [],
      markers: [],
      transitions: [],
      past: [],
      future: [],
      tracks: DEFAULT_TRACKS,
      selectedClipId: null,
      selectedClipIds: [],
      playhead: 0,
      playing: false,
      storageMode: 'browser',
    })
    get().persist()
  },

  openProject: async (id) => {
    get().persist()
    setCurrentProjectId(id)
    mediaRuntime.dispose()
    for (const asset of get().assets) URL.revokeObjectURL(asset.objectUrl)
    set({ hydrated: false })
    await get().hydrate()
  },

  renameProject: (name) => {
    const next = name.trim() || 'Untitled project'
    set({ projectName: next })
    get().persist()
  },

  duplicateProject: async () => {
    const snapshot = snapshotFromState(get())
    await get().createProject(`${snapshot.projectName} copy`)
    for (const asset of snapshot.assets) {
      const stored = await loadMediaBlob(asset.id)
      if (!stored) continue
      const copyId = createId('asset')
      await saveMediaBlob({ id: copyId, blob: stored.blob, name: stored.name, mimeType: stored.mimeType })
      snapshot.assets = snapshot.assets.map((item) => item.id === asset.id ? { ...item, id: copyId } : item)
      snapshot.clips = snapshot.clips.map((clip) => clip.assetId === asset.id ? { ...clip, assetId: copyId } : clip)
    }
    await get().restoreSnapshot(snapshot)
    set({ projectName: `${snapshot.projectName} copy` })
    get().persist()
  },

  deleteProject: async (id) => {
    const opening = get().projectId === id
    const snapshot = opening ? snapshotFromState(get()) : null
    removeProjectRecord(id)
    if (snapshot) {
      const remaining = loadCatalog()
      const stillUsed = new Set<string>()
      for (const record of remaining) {
        setCurrentProjectId(record.id)
        const other = loadProjectSnapshot()
        for (const asset of other?.assets ?? []) stillUsed.add(asset.id)
      }
      for (const asset of snapshot.assets) {
        if (!stillUsed.has(asset.id)) await deleteMediaBlob(asset.id).catch(() => undefined)
      }
    }
    if (opening) {
      const next = loadCatalog()[0]
      if (next) await get().openProject(next.id)
      else await get().createProject()
    }
  },

  exportPackage: async () => {
    const blob = await exportProjectPackage(snapshotFromState(get()))
    downloadBlob(blob, `${get().projectName.replace(/\s+/g, '-') || 'project'}.kdcut`)
    set({ statusMessage: 'Exported project package' })
  },

  importPackage: async (file) => {
    try {
      const { snapshot, missing } = await importProjectPackage(file)
      await get().createProject(snapshot.projectName)
      await get().restoreSnapshot(snapshot)
      set({ statusMessage: missing.length ? `Imported with ${missing.length} missing media file(s)` : 'Imported project package' })
    } catch (error) {
      set({ statusMessage: error instanceof Error ? error.message : 'Could not import this package' })
    }
  },

  saveProjectToFolder: async () => {
    if (!folderApiAvailable() || !window.showDirectoryPicker) {
      set({ statusMessage: 'This browser keeps projects in local storage.' })
      return
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
      const id = get().projectId ?? createId('project')
      await saveDirectoryHandle(id, handle)
      set({ projectId: id, storageMode: 'folder' })
      await writeProjectFolder(handle, snapshotFromState(get()))
      get().persist()
      set({ statusMessage: 'Saving this project to the chosen folder' })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      set({ statusMessage: 'Could not save the project to that folder' })
    }
  },

  openProjectFromFolder: async () => {
    if (!folderApiAvailable() || !window.showDirectoryPicker) {
      set({ statusMessage: 'This browser cannot open a project folder.' })
      return
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
      const { snapshot, missing } = await readProjectFolder(handle)
      await get().createProject(snapshot.projectName)
      const id = get().projectId
      if (id) await saveDirectoryHandle(id, handle)
      set({ storageMode: 'folder' })
      await get().restoreSnapshot(snapshot)
      set({ statusMessage: missing.length ? 'Opened folder project with missing media' : 'Opened project from folder' })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      set({ statusMessage: error instanceof Error ? error.message : 'Could not open that folder' })
    }
  },

  relinkAsset: async (assetId, file) => {
    const asset = get().assets.find((item) => item.id === assetId)
    if (!asset) return
    const imported = await importMediaFile(file)
    if (imported.kind !== asset.kind) {
      URL.revokeObjectURL(imported.objectUrl)
      await deleteMediaBlob(imported.id)
      set({ statusMessage: 'That file is a different media type.' })
      return
    }
    if (asset.kind !== 'image' && Math.abs(imported.duration - asset.duration) > 0.35) {
      URL.revokeObjectURL(imported.objectUrl)
      await deleteMediaBlob(imported.id)
      set({ statusMessage: 'That file duration does not match the missing media.' })
      return
    }
    const stored = await loadMediaBlob(imported.id)
    if (stored) await saveMediaBlob({ ...stored, id: assetId })
    await deleteMediaBlob(imported.id)
    URL.revokeObjectURL(imported.objectUrl)
    URL.revokeObjectURL(asset.objectUrl)
    const blob = (await loadMediaBlob(assetId))?.blob
    if (!blob) return
    set({
      assets: get().assets.map((item) => item.id === assetId
        ? { ...item, objectUrl: URL.createObjectURL(blob), offline: false, duration: imported.duration, width: imported.width, height: imported.height }
        : item),
      statusMessage: `Relinked ${asset.name}`,
    })
    get().persist()
  },

  relinkFromFolder: async () => {
    if (!window.showDirectoryPicker) {
      set({ statusMessage: 'Choose Relink media on each offline item.' })
      return
    }
    const dir = await window.showDirectoryPicker()
    const missing = get().assets.filter((asset) => asset.offline)
    for (const asset of missing) {
      try {
        const file = await (await dir.getFileHandle(asset.name)).getFile()
        await get().relinkAsset(asset.id, file)
      } catch {
        // Leave unmatched files offline.
      }
    }
  },

  replaceClipMedia: async (clipId, assetId) => {
    const clip = get().clips.find((item) => item.id === clipId)
    const asset = get().assets.find((item) => item.id === assetId)
    if (!clip || !asset) return
    const applied = applyEngineCommand(engineState(get()), {
      v: 1,
      type: 'ReplaceClipMedia',
      clipId,
      assetId,
      name: asset.name,
      kind: asset.kind,
      sourceDuration: asset.kind === 'image' ? null : asset.duration,
    })
    if (!applied.ok) {
      set({ statusMessage: applied.error })
      return
    }
    set((state) => ({
      clips: applied.timeline.clips,
      past: appendHistory(state.past, cloneClips(state.clips)),
      future: [],
      statusMessage: applied.message,
    }))
    get().persist()
  },

  addSelectedAssets: (assetIds, atPlayhead = false) => {
    if (assetIds.length === 0) return
    const before = cloneClips(get().clips)
    for (const assetId of assetIds) {
      const asset = get().assets.find((item) => item.id === assetId)
      if (!asset || asset.offline) continue
      if (atPlayhead) get().insertAsset(assetId, 'insert')
      else get().addAssetToTimeline(assetId)
    }
    set((state) => ({
      past: [...state.past.slice(0, Math.max(0, state.past.length - assetIds.length)), before],
      future: [],
      statusMessage: `Added ${assetIds.length} item${assetIds.length === 1 ? '' : 's'} to the timeline`,
    }))
    get().persist()
  },

  createFolder: (name) => {
    const folder = { id: createId('folder'), name: name.trim() || 'Folder' }
    set({ folders: [...get().folders, folder] })
    get().persist()
  },

  renameFolder: (id, name) => {
    set({ folders: get().folders.map((folder) => folder.id === id ? { ...folder, name: name.trim() || folder.name } : folder) })
    get().persist()
  },

  deleteFolder: (id) => {
    set({
      folders: get().folders.filter((folder) => folder.id !== id),
      assets: get().assets.map((asset) => asset.folderId === id ? { ...asset, folderId: undefined } : asset),
    })
    get().persist()
  },

  moveAssetToFolder: (assetId, folderId) => {
    set({
      assets: get().assets.map((asset) => asset.id === assetId ? { ...asset, folderId: folderId ?? undefined } : asset),
    })
    get().persist()
  },

  removeUnusedMedia: async () => {
    const unused = unusedAssets(get().assets, get().clips)
    if (unused.length === 0) {
      set({ statusMessage: 'Every media item is used on the timeline.' })
      return
    }
    if (!window.confirm(`Remove ${unused.length} unused media item(s)? This cannot be undone.`)) return
    for (const asset of unused) {
      URL.revokeObjectURL(asset.objectUrl)
      await deleteMediaBlob(asset.id).catch(() => undefined)
    }
    const ids = new Set(unused.map((asset) => asset.id))
    set({ assets: get().assets.filter((asset) => !ids.has(asset.id)), statusMessage: 'Removed unused media' })
    get().persist()
  },

  exportTimelineOtio: () => {
    const snapshot = snapshotFromState(get())
    const summary = summarizeUnsupported(snapshot)
    if (summary.unsupported.length > 0 && !window.confirm(`This export cannot keep: ${summary.unsupported.join(', ')}. Continue?`)) return
    downloadBlob(new Blob([exportOtio(snapshot)], { type: 'application/json' }), `${get().projectName || 'timeline'}.otio`)
  },

  exportTimelineEdl: () => {
    const snapshot = snapshotFromState(get())
    const summary = summarizeUnsupported(snapshot)
    if (summary.unsupported.length > 0 && !window.confirm(`This EDL cannot keep: ${summary.unsupported.join(', ')}. Continue?`)) return
    downloadBlob(new Blob([exportEdl(snapshot)], { type: 'text/plain' }), `${get().projectName || 'timeline'}.edl`)
  },

  importTimelineFile: async (file) => {
    try {
      const text = await file.text()
      const imported = file.name.toLowerCase().endsWith('.edl')
        ? { snapshot: importEdl(text, get().frameRate), mediaNames: [] as string[] }
        : importOtio(text)
      await get().createProject(imported.snapshot.projectName)
      await get().restoreSnapshot(imported.snapshot)
      set({ statusMessage: 'Imported timeline. Relink media files if they are offline.' })
    } catch (error) {
      set({ statusMessage: error instanceof Error ? error.message : 'Could not import this timeline' })
    }
  },

  applyTemplate: async (templateId) => {
    const template = listTemplates().find((item) => item.id === templateId)
    if (!template) return
    await get().createProject(template.name)
    set({
      width: template.width,
      height: template.height,
      frameRate: template.frameRate,
      tracks: template.tracks,
      clips: template.clips.map((clip) => ({ ...clip, id: createId('clip') })),
      markers: template.markers ?? [],
    })
    get().persist()
  },

  saveCurrentAsTemplate: (name) => {
    saveTemplate(templateFromSnapshot(snapshotFromState(get()), name))
    set({ statusMessage: 'Saved template on this device' })
  },
}))
