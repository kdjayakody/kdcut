import type { ProjectSnapshot, TimelineClip, TimelineMarker, Track } from '../types'

const MAX_OTIO_BYTES = 8 * 1024 * 1024

export interface TimelineExchangeSummary {
  unsupported: string[]
}

export function summarizeUnsupported(snapshot: ProjectSnapshot): TimelineExchangeSummary {
  const unsupported: string[] = []
  if (snapshot.clips.some((clip) => clip.kind === 'text')) unsupported.push('Text overlays')
  if (snapshot.clips.some((clip) => clip.kind === 'generated')) unsupported.push('Generated clips')
  if (snapshot.clips.some((clip) => clip.keyframes || clip.crop || (clip.speed !== undefined && clip.speed !== 1))) {
    unsupported.push('Keyframes, crop or speed changes')
  }
  if ((snapshot.transitions ?? []).length > 0) unsupported.push('Transitions')
  if (snapshot.clips.some((clip) => clip.eq || clip.compressor || clip.voice || clip.denoiseLuma)) {
    unsupported.push('Effects')
  }
  return { unsupported }
}

function rateParts(fps: number): { num: number; den: number; rate: number } {
  if (Math.abs(fps - 23.976) < 0.001) return { num: 24000, den: 1001, rate: 24000 / 1001 }
  if (Math.abs(fps - 29.97) < 0.001) return { num: 30000, den: 1001, rate: 30000 / 1001 }
  if (Math.abs(fps - 59.94) < 0.001) return { num: 60000, den: 1001, rate: 60000 / 1001 }
  const rounded = Math.round(fps) || 30
  return { num: rounded, den: 1, rate: rounded }
}

function rational(seconds: number, fps: number) {
  const { rate } = rateParts(fps)
  return { OTIO_SCHEMA: 'RationalTime.1', value: Math.round(seconds * rate), rate }
}

function range(start: number, duration: number, fps: number) {
  return {
    OTIO_SCHEMA: 'TimeRange.1',
    start_time: rational(start, fps),
    duration: rational(duration, fps),
  }
}

function fileNameOnly(name: string): string {
  return name.replace(/^.*[\\/]/, '')
}

export function exportOtio(snapshot: ProjectSnapshot): string {
  const fps = snapshot.frameRate ?? 30
  const assets = new Map(snapshot.assets.map((asset) => [asset.id, asset]))
  const tracks = snapshot.tracks.map((track) => {
    const clips = snapshot.clips
      .filter((clip) => clip.trackId === track.id && clip.kind !== 'text' && clip.kind !== 'generated')
      .sort((a, b) => a.start - b.start)
    const children: unknown[] = []
    let cursor = 0
    for (const clip of clips) {
      if (clip.start > cursor + 1e-6) {
        children.push({
          OTIO_SCHEMA: 'Gap.1',
          name: 'Gap',
          source_range: range(0, clip.start - cursor, fps),
        })
      }
      const asset = clip.assetId ? assets.get(clip.assetId) : undefined
      children.push({
        OTIO_SCHEMA: 'Clip.1',
        name: clip.name,
        source_range: range(clip.trimIn, clip.trimOut - clip.trimIn, fps),
        media_reference: {
          OTIO_SCHEMA: 'ExternalReference.1',
          target_url: fileNameOnly(asset?.name ?? clip.name),
        },
        metadata: {
          kdcut: {
            speed: clip.speed ?? 1,
            kind: clip.kind,
          },
        },
      })
      cursor = clip.start + clip.duration
    }
    return {
      OTIO_SCHEMA: 'Track.1',
      name: track.name,
      kind: track.kind === 'audio' ? 'Audio' : 'Video',
      children,
    }
  })

  const markers = (snapshot.markers ?? []).map((marker) => ({
    OTIO_SCHEMA: 'Marker.2',
    name: marker.label,
    marked_range: range(marker.time, 0, fps),
    color: marker.color,
  }))

  return JSON.stringify(
    {
      OTIO_SCHEMA: 'Timeline.1',
      name: snapshot.projectName,
      global_start_time: rational(0, fps),
      tracks: {
        OTIO_SCHEMA: 'Stack.1',
        name: 'tracks',
        children: tracks,
        markers,
      },
      metadata: { kdcut: { frameRate: fps, width: snapshot.width, height: snapshot.height } },
    },
    null,
    2,
  )
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function secondsOf(value: unknown, fallbackRate: number): number {
  const rec = asRecord(value)
  if (!rec) return 0
  const rate = typeof rec.rate === 'number' && rec.rate > 0 ? rec.rate : fallbackRate
  const frames = typeof rec.value === 'number' ? rec.value : 0
  return frames / rate
}

export function importOtio(text: string): { snapshot: ProjectSnapshot; mediaNames: string[] } {
  if (text.length > MAX_OTIO_BYTES) throw new Error('This timeline file is too large.')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('This timeline file is not valid JSON.')
  }
  const root = asRecord(parsed)
  if (!root || root.OTIO_SCHEMA !== 'Timeline.1') throw new Error('This file is not an OpenTimelineIO timeline.')
  const stack = asRecord(root.tracks)
  const children = Array.isArray(stack?.children) ? stack!.children : []
  const meta = asRecord(asRecord(root.metadata)?.kdcut)
  const fps = typeof meta?.frameRate === 'number' ? meta.frameRate : 30
  const tracks: Track[] = []
  const clips: TimelineClip[] = []
  const mediaNames = new Set<string>()
  const assets: ProjectSnapshot['assets'] = []

  children.forEach((child, trackIndex) => {
    const track = asRecord(child)
    if (!track || track.OTIO_SCHEMA !== 'Track.1') return
    const kind = track.kind === 'Audio' ? 'audio' : 'video'
    const trackId = `track_${kind}_${trackIndex}`
    tracks.push({ id: trackId, kind, name: typeof track.name === 'string' ? track.name : `Track ${trackIndex + 1}` })
    let cursor = 0
    const items = Array.isArray(track.children) ? track.children : []
    items.forEach((item, clipIndex) => {
      const node = asRecord(item)
      if (!node) return
      const source = asRecord(node.source_range)
      const duration = secondsOf(source?.duration, fps)
      if (node.OTIO_SCHEMA === 'Gap.1') {
        cursor += duration
        return
      }
      if (node.OTIO_SCHEMA !== 'Clip.1') return
      const start = secondsOf(source?.start_time, fps)
      const ref = asRecord(node.media_reference)
      const fileName = fileNameOnly(typeof ref?.target_url === 'string' ? ref.target_url : String(node.name ?? 'clip'))
      mediaNames.add(fileName)
      let asset = assets.find((entry) => entry.name === fileName)
      if (!asset) {
        asset = {
          id: `asset_${fileName}_${assets.length}`,
          name: fileName,
          kind: kind === 'audio' ? 'audio' : 'video',
          mimeType: kind === 'audio' ? 'audio/wav' : 'video/mp4',
          duration: start + duration,
          size: 0,
        }
        assets.push(asset)
      }
      clips.push({
        id: `clip_${trackIndex}_${clipIndex}`,
        trackId,
        assetId: asset.id,
        kind: asset.kind,
        name: typeof node.name === 'string' ? node.name : fileName,
        start: cursor,
        duration,
        trimIn: start,
        trimOut: start + duration,
        volume: 1,
        opacity: 1,
      })
      cursor += duration
    })
  })

  const markers: TimelineMarker[] = []
  const markerList = Array.isArray(stack?.markers) ? stack!.markers : []
  markerList.forEach((item, index) => {
    const marker = asRecord(item)
    if (!marker) return
    const marked = asRecord(marker.marked_range)
    markers.push({
      id: `marker_${index}`,
      time: secondsOf(marked?.start_time, fps),
      label: typeof marker.name === 'string' ? marker.name : 'Marker',
      color: typeof marker.color === 'string' ? marker.color : '#ff6b4a',
    })
  })

  if (tracks.length === 0) throw new Error('This timeline has no tracks.')
  return {
    mediaNames: [...mediaNames],
    snapshot: {
      version: 1,
      projectName: typeof root.name === 'string' ? root.name : 'Imported timeline',
      width: typeof meta?.width === 'number' ? meta.width : 1280,
      height: typeof meta?.height === 'number' ? meta.height : 720,
      assets,
      clips,
      tracks,
      markers,
      frameRate: fps,
    },
  }
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0')
}

function edlTime(seconds: number, fps: number): string {
  const { rate } = rateParts(fps)
  const total = Math.round(seconds * rate)
  const ff = total % Math.round(rate)
  const whole = Math.floor(total / Math.round(rate))
  const ss = whole % 60
  const mm = Math.floor(whole / 60) % 60
  const hh = Math.floor(whole / 3600)
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`
}

export function exportEdl(snapshot: ProjectSnapshot): string {
  const fps = snapshot.frameRate ?? 30
  const video = snapshot.tracks.find((track) => track.kind === 'video')
  const clips = snapshot.clips
    .filter((clip) => clip.trackId === video?.id && (clip.kind === 'video' || clip.kind === 'image'))
    .sort((a, b) => a.start - b.start)
  const lines = [`TITLE: ${snapshot.projectName}`, 'FCM: NON-DROP FRAME', '']
  clips.forEach((clip, index) => {
    const num = pad(index + 1, 3)
    lines.push(
      `${num}  AX       V     C        ${edlTime(clip.trimIn, fps)} ${edlTime(clip.trimOut, fps)} ${edlTime(clip.start, fps)} ${edlTime(clip.start + clip.duration, fps)}`,
    )
    lines.push(`* FROM CLIP NAME: ${fileNameOnly(clip.name)}`)
  })
  return `${lines.join('\n')}\n`
}

export function importEdl(text: string, fps = 30): ProjectSnapshot {
  if (text.length > MAX_OTIO_BYTES) throw new Error('This timeline file is too large.')
  const { rate } = rateParts(fps)
  const parse = (stamp: string) => {
    const match = /^(\d+):(\d+):(\d+):(\d+)$/.exec(stamp)
    if (!match) throw new Error('This EDL has an invalid timecode.')
    const frames = ((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3])) * Math.round(rate) + Number(match[4])
    return frames / rate
  }
  const clips: TimelineClip[] = []
  const assets: ProjectSnapshot['assets'] = []
  const lines = text.split(/\r?\n/)
  let pendingName = 'clip'
  for (const line of lines) {
    const event = /^(\d+)\s+\S+\s+V\s+C\s+(\d+:\d+:\d+:\d+)\s+(\d+:\d+:\d+:\d+)\s+(\d+:\d+:\d+:\d+)\s+(\d+:\d+:\d+:\d+)/.exec(line)
    if (event) {
      const trimIn = parse(event[2])
      const trimOut = parse(event[3])
      const start = parse(event[4])
      const end = parse(event[5])
      const name = pendingName
      const assetId = `asset_${clips.length}`
      assets.push({
        id: assetId,
        name,
        kind: 'video',
        mimeType: 'video/mp4',
        duration: trimOut,
        size: 0,
      })
      clips.push({
        id: `clip_${clips.length}`,
        trackId: 'track_video',
        assetId,
        kind: 'video',
        name,
        start,
        duration: Math.max(0.1, end - start),
        trimIn,
        trimOut,
        volume: 1,
        opacity: 1,
      })
      continue
    }
    const named = /^\* FROM CLIP NAME:\s*(.+)$/.exec(line)
    if (named && clips.length > 0) {
      const clip = clips[clips.length - 1]
      clip.name = fileNameOnly(named[1].trim())
      const asset = assets.find((item) => item.id === clip.assetId)
      if (asset) asset.name = clip.name
    } else if (named) {
      pendingName = fileNameOnly(named[1].trim())
    }
  }
  if (clips.length === 0) throw new Error('This EDL has no video cuts.')
  return {
    version: 1,
    projectName: 'Imported EDL',
    width: 1280,
    height: 720,
    assets,
    clips,
    tracks: [{ id: 'track_video', kind: 'video', name: 'V1  Video / Image' }],
    frameRate: fps,
  }
}
