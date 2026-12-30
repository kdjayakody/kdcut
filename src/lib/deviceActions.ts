import { applyEngineCommand } from '../engine/core'
import { detectBeats, type BeatMarkerMode } from './beatDetect'
import { decodeAssetChannels, mixMono } from './decodeAudio'
import { createId } from './ids'
import { importMediaBlob } from './media'
import { sampleClipFrames } from './sampleFrames'
import { detectSubjectCenter, reframeOffset, smoothCenters } from './saliency'
import { buildStabilizePath } from './stabilize'
import { rememberStabilizePath } from './clipVisualFx'
import { syncByAudio } from './audioSync'
import { trackRegionOverFrames, type TrackRegion } from './motionTrack'
import { encodeStereoWav, isolateVocals, type VocalStemKind } from './vocalIsolate'
import { saveMediaBlob, loadMediaBlob } from './mediaStore'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip, TimelineMarker, Track } from '../types'

let activeAbort: AbortController | null = null

export function cancelDeviceWork(): void {
  activeAbort?.abort()
  activeAbort = null
  useProjectStore.getState().setBusyLabel(null)
  useProjectStore.getState().setExportProgress(null)
}

function beginWork(label: string): AbortController {
  activeAbort?.abort()
  activeAbort = new AbortController()
  useProjectStore.getState().setBusyLabel(label)
  useProjectStore.getState().setExportProgress(0)
  return activeAbort
}

function endWork(): void {
  activeAbort = null
  useProjectStore.getState().setBusyLabel(null)
  useProjectStore.getState().setExportProgress(null)
}

function selectedClip(): TimelineClip | null {
  const state = useProjectStore.getState()
  return state.clips.find((clip) => clip.id === state.selectedClipId) ?? null
}

function engineState() {
  const state = useProjectStore.getState()
  return {
    clips: state.clips,
    tracks: state.tracks,
    markers: state.markers,
    transitions: state.transitions,
    playhead: state.playhead,
    frameRate: state.frameRate,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
  }
}

export async function restoreDeviceCaches(): Promise<void> {
  const clips = useProjectStore.getState().clips
  for (const clip of clips) {
    if (!clip.stabilizeCache) continue
    const stored = await loadMediaBlob(clip.stabilizeCache)
    if (!stored) continue
    try {
      const path = JSON.parse(await stored.blob.text()) as { samples: Array<{ time: number; dx: number; dy: number }>; crop: number }
      rememberStabilizePath(clip.stabilizeCache, path)
    } catch {
      // Ignore a corrupt analysis cache; the clip can be analysed again.
    }
  }
}

export async function isolateClipVocals(kind: VocalStemKind): Promise<void> {
  const clip = selectedClip()
  const state = useProjectStore.getState()
  const asset = clip?.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
  if (!clip || !asset || (clip.kind !== 'audio' && clip.kind !== 'video')) {
    state.setStatusMessage('Select an audio or video clip to isolate vocals')
    return
  }
  const work = beginWork(kind === 'voice' ? 'Isolating voice…' : 'Removing voice…')
  try {
    const decoded = await decodeAssetChannels(asset)
    if (!decoded) throw new Error('This clip has no audio to isolate')
    const stems = isolateVocals(decoded.left, decoded.right, decoded.sampleRate, kind, (ratio) => {
      useProjectStore.getState().setExportProgress(ratio)
    }, work.signal)
    const blob = encodeStereoWav(stems.left, stems.right, decoded.sampleRate)
    const stemAsset = await importMediaBlob(blob, `${clip.name} ${kind}.wav`, 'audio')
    const audioTrack = useProjectStore.getState().tracks.find((track) => track.kind === 'audio')
    if (!audioTrack) throw new Error('No audio track')
    const stemClip: TimelineClip = {
      id: createId('clip'),
      trackId: audioTrack.id,
      assetId: stemAsset.id,
      kind: 'audio',
      name: stemAsset.name,
      start: clip.start,
      duration: clip.duration,
      trimIn: clip.trimIn,
      trimOut: clip.trimIn + clip.duration,
      volume: 1,
      opacity: 1,
    }
    const added = applyEngineCommand(engineState(), { v: 1, type: 'AddClip', clip: stemClip })
    if (!added.ok) throw new Error(added.error)
    useProjectStore.getState().commitDeviceEdit(kind === 'voice' ? 'Isolate voice' : 'Remove voice', {
      assets: [...useProjectStore.getState().assets, stemAsset],
      clips: added.timeline.clips,
    })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Vocal isolation failed')
    }
  } finally {
    endWork()
  }
}

export async function detectClipBeats(mode: BeatMarkerMode): Promise<void> {
  const clip = selectedClip()
  const state = useProjectStore.getState()
  const asset = clip?.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
  if (!clip || !asset) {
    state.setStatusMessage('Select a clip with audio to detect beats')
    return
  }
  const work = beginWork('Detecting beats…')
  try {
    const decoded = await decodeAssetChannels(asset)
    if (!decoded) throw new Error('This clip has no audio to analyse')
    const analysis = detectBeats(mixMono(decoded.left, decoded.right), decoded.sampleRate, mode, (ratio) => {
      useProjectStore.getState().setExportProgress(ratio)
    }, work.signal)
    const markers: TimelineMarker[] = [
      ...state.markers,
      ...analysis.beats.map((time, index) => ({
        id: createId('marker'),
        time: clip.start + Math.max(0, time - clip.trimIn),
        label: mode === 'bar' ? `Bar ${index + 1}` : `Beat ${index + 1}`,
        color: '#5eead4',
      })),
    ]
    const replaced = applyEngineCommand(engineState(), {
      v: 1,
      type: 'ReplaceTimeline',
      clips: state.clips,
      markers,
      tracks: state.tracks,
    })
    if (!replaced.ok) throw new Error(replaced.error)
    useProjectStore.getState().commitDeviceEdit('Add beat markers', { markers: replaced.timeline.markers })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Beat detection failed')
    }
  } finally {
    endWork()
  }
}

export async function enhanceSelectedClip(scale: 2 | 4): Promise<void> {
  const clip = selectedClip()
  if (!clip || (clip.kind !== 'video' && clip.kind !== 'image')) {
    useProjectStore.getState().setStatusMessage('Select a video or image clip to enhance')
    return
  }
  useProjectStore.getState().updateClip(clip.id, { enhanceScale: scale })
}

export async function autoReframeSelected(target: '9:16' | '1:1', speed: number): Promise<void> {
  const clip = selectedClip()
  const state = useProjectStore.getState()
  const asset = clip?.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
  if (!clip || !asset || (clip.kind !== 'video' && clip.kind !== 'image')) {
    state.setStatusMessage('Select a video or image clip to reframe')
    return
  }
  const work = beginWork('Reframing…')
  try {
    const frames = await sampleClipFrames(clip, asset, clip.kind === 'image' ? 1 : 0.25, 160, (ratio) => {
      useProjectStore.getState().setExportProgress(ratio)
    }, work.signal)
    const centers = smoothCenters(frames.map((frame) => detectSubjectCenter(frame.data, frame.width, frame.height)), speed)
    const sourceAspect = (asset.width ?? state.width) / Math.max(1, asset.height ?? state.height)
    const width = target === '9:16' ? 1080 : 1080
    const height = target === '9:16' ? 1920 : 1080
    const targetAspect = width / height
    const keyframes = {
      ...(clip.keyframes ?? {}),
      x: centers.map((center, index) => ({
        time: frames[index]?.time ?? 0,
        value: reframeOffset(center, sourceAspect, targetAspect).x,
        easing: 'linear' as const,
      })),
      y: centers.map((center, index) => ({
        time: frames[index]?.time ?? 0,
        value: reframeOffset(center, sourceAspect, targetAspect).y,
        easing: 'linear' as const,
      })),
    }
    const keyed = applyEngineCommand(engineState(), { v: 1, type: 'SetClipKeyframes', clipId: clip.id, keyframes })
    if (!keyed.ok) throw new Error(keyed.error)
    const filled = applyEngineCommand({ ...engineState(), clips: keyed.timeline.clips }, {
      v: 1,
      type: 'UpdateClip',
      clipId: clip.id,
      patch: { fit: 'fill' },
      sourceDuration: asset.duration,
    })
    if (!filled.ok) throw new Error(filled.error)
    useProjectStore.getState().commitDeviceEdit('Auto reframe', {
      clips: filled.timeline.clips,
      width,
      height,
    })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Auto reframe failed')
    }
  } finally {
    endWork()
  }
}

export async function trackSelectedRegion(region: TrackRegion, overlayId?: string): Promise<void> {
  const clip = selectedClip()
  const state = useProjectStore.getState()
  const asset = clip?.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
  if (!clip || !asset || clip.kind !== 'video') {
    state.setStatusMessage('Select a video clip to track')
    return
  }
  const overlay = state.clips.find((item) => item.id === overlayId) ?? state.clips.find((item) => item.kind === 'text')
  if (!overlay) {
    state.setStatusMessage('Add a text overlay to attach the track')
    return
  }
  const work = beginWork('Tracking motion…')
  try {
    const frames = await sampleClipFrames(clip, asset, 0.1, 240, (ratio) => {
      useProjectStore.getState().setExportProgress(ratio)
    }, work.signal)
    const points = trackRegionOverFrames(frames, region, 16, undefined, work.signal)
    const keyframes = {
      ...(overlay.keyframes ?? {}),
      x: points.map((point) => ({ time: point.time, value: point.x, easing: 'linear' as const })),
      y: points.map((point) => ({ time: point.time, value: point.y, easing: 'linear' as const })),
    }
    const keyed = applyEngineCommand(engineState(), { v: 1, type: 'SetClipKeyframes', clipId: overlay.id, keyframes })
    if (!keyed.ok) throw new Error(keyed.error)
    useProjectStore.getState().commitDeviceEdit('Apply motion track', { clips: keyed.timeline.clips })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Motion tracking failed')
    }
  } finally {
    endWork()
  }
}

export async function stabilizeSelectedClip(strength: number): Promise<void> {
  const clip = selectedClip()
  const state = useProjectStore.getState()
  const asset = clip?.assetId ? state.assets.find((item) => item.id === clip.assetId) : undefined
  if (!clip || !asset || clip.kind !== 'video') {
    state.setStatusMessage('Select a video clip to stabilize')
    return
  }
  const work = beginWork('Stabilizing…')
  try {
    const frames = await sampleClipFrames(clip, asset, 0.08, 160, (ratio) => {
      useProjectStore.getState().setExportProgress(ratio * 0.8)
    }, work.signal)
    const path = buildStabilizePath(frames, strength, (ratio) => {
      useProjectStore.getState().setExportProgress(0.8 + ratio * 0.2)
    }, work.signal)
    const cacheId = `stabilize:${clip.id}`
    await saveMediaBlob({
      id: cacheId,
      blob: new Blob([JSON.stringify(path)], { type: 'application/json' }),
      name: cacheId,
      mimeType: 'application/json',
    })
    rememberStabilizePath(cacheId, path)
    const updated = applyEngineCommand(engineState(), {
      v: 1,
      type: 'UpdateClip',
      clipId: clip.id,
      patch: { stabilize: { enabled: true, strength, crop: path.crop }, stabilizeCache: cacheId },
      sourceDuration: asset.duration,
    })
    if (!updated.ok) throw new Error(updated.error)
    useProjectStore.getState().commitDeviceEdit('Stabilize clip', { clips: updated.timeline.clips })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Stabilization failed')
    }
  } finally {
    endWork()
  }
}

export async function createMulticamFromSelection(): Promise<void> {
  const state = useProjectStore.getState()
  const selected = state.clips.filter((clip) => state.selectedClipIds.includes(clip.id) && clip.kind === 'video')
  if (selected.length < 2) {
    state.setStatusMessage('Select two or more video clips to create a multicam group')
    return
  }
  const work = beginWork('Syncing camera angles…')
  try {
    const decoded = []
    for (const clip of selected) {
      const asset = state.assets.find((item) => item.id === clip.assetId)
      if (!asset) throw new Error('Missing media for a selected clip')
      const audio = await decodeAssetChannels(asset)
      if (!audio) throw new Error('Each angle needs audio to sync')
      decoded.push({ clip, mono: mixMono(audio.left, audio.right), sampleRate: audio.sampleRate })
    }
    const reference = decoded[0]
    let clips = state.clips.map((clip) => ({ ...clip }))
    let tracks = state.tracks.map((track) => ({ ...track }))
    const groupId = createId('multicam')
    for (let i = 0; i < decoded.length; i += 1) {
      if (work.signal.aborted) throw new DOMException('Cancelled', 'AbortError')
      const item = decoded[i]
      const offset = i === 0 ? 0 : syncByAudio(reference.mono, item.mono, reference.sampleRate).offset
      let trackId = item.clip.trackId
      if (i > 0) {
        const track: Track = { id: createId('track'), kind: 'video', name: `Angle ${i + 1}` }
        tracks = [...tracks, track]
        trackId = track.id
      }
      clips = clips.map((clip) => clip.id === item.clip.id
        ? {
            ...clip,
            trackId,
            start: Math.max(0, reference.clip.start + offset),
            multicamGroupId: groupId,
            multicamAngle: i + 1,
            muteEmbeddedAudio: i !== 0,
            opacity: i === 0 ? 1 : 0,
          }
        : clip)
      useProjectStore.getState().setExportProgress((i + 1) / decoded.length)
    }
    useProjectStore.getState().commitDeviceEdit('Create multicam group', { clips, tracks })
  } catch (error) {
    if ((error as DOMException).name !== 'AbortError') {
      useProjectStore.getState().setStatusMessage(error instanceof Error ? error.message : 'Multicam sync failed')
    }
  } finally {
    endWork()
  }
}

export function switchMulticamAngle(angle: number): void {
  const state = useProjectStore.getState()
  const group = state.clips.filter((clip) => clip.multicamGroupId)
  if (group.length === 0) return
  const groupId = group.find((clip) => state.playhead >= clip.start && state.playhead < clip.start + clip.duration)?.multicamGroupId
    ?? group[0].multicamGroupId
  if (!groupId) return
  let clips = state.clips.map((clip) => ({ ...clip }))
  const members = clips.filter((clip) => clip.multicamGroupId === groupId)
  const playhead = state.playhead
  for (const member of members) {
    if (playhead <= member.start + 0.05 || playhead >= member.start + member.duration - 0.05) continue
    const split = applyEngineCommand({ ...engineState(), clips }, {
      v: 1,
      type: 'SplitClip',
      clipId: member.id,
      playhead,
      newClipId: createId('clip'),
    })
    if (split.ok) clips = split.timeline.clips
  }
  clips = clips.map((clip) => {
    if (clip.multicamGroupId !== groupId) return clip
    if (playhead < clip.start || playhead >= clip.start + clip.duration) return clip
    return { ...clip, opacity: clip.multicamAngle === angle ? 1 : 0 }
  })
  useProjectStore.getState().commitDeviceEdit(`Switch to angle ${angle}`, { clips })
}
