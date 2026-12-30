import type { MediaAsset, TimelineClip, Track } from '../types'
import { clipSpeed } from './clipSpeed'

export interface SmartSegment {
  start: number
  end: number
  mode: 'copy' | 'render'
  clipId?: string
  reason: string
}

export interface SmartExportPlan {
  possible: boolean
  copyRatio: number
  segments: SmartSegment[]
  message: string
}

function clipNeedsRender(clip: TimelineClip): string | null {
  if (clip.kind === 'text' || clip.kind === 'image' || clip.kind === 'generated') return 'composited layer'
  if (clip.reversed) return 'reversed clip'
  if (clipSpeed(clip) !== 1) return 'speed change'
  if ((clip.opacity ?? 1) < 0.999) return 'opacity'
  if (clip.scale && clip.scale !== 1) return 'transform'
  if (clip.rotation) return 'transform'
  if (clip.crop) return 'crop'
  if (clip.keyframes) return 'keyframes'
  if (clip.denoiseLuma || clip.denoiseChroma) return 'effect'
  if (clip.deinterlace && clip.deinterlace !== 'off') return 'deinterlace'
  if (clip.fadeIn || clip.fadeOut) return 'fade'
  return null
}

export function planSmartExport(options: {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  startTime: number
  duration: number
  width: number
  height: number
}): SmartExportPlan {
  const end = options.startTime + options.duration
  const visual = options.clips.filter((clip) => clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' || clip.kind === 'text')
  const hidden = new Set(options.tracks.filter((track) => track.hidden).map((track) => track.id))
  const visible = visual.filter((clip) => !hidden.has(clip.trackId))
  const assets = new Map(options.assets.map((asset) => [asset.id, asset]))

  if (visible.length === 0) {
    return { possible: false, copyRatio: 0, segments: [], message: 'Smart export needs a video clip to copy.' }
  }

  const overlapping = visible.some((clip, index) =>
    visible.some((other, otherIndex) => otherIndex > index && clip.start < other.start + other.duration && other.start < clip.start + clip.duration && clip.trackId !== other.trackId),
  )
  if (overlapping || visible.some((clip) => clip.kind !== 'video')) {
    return {
      possible: false,
      copyRatio: 0,
      segments: [{ start: options.startTime, end, mode: 'render', reason: 'mixed layers' }],
      message: 'Smart export fell back to a full render because the timeline has overlays or mixed layers.',
    }
  }

  const codecs = new Set(visible.map((clip) => assets.get(clip.assetId ?? '')?.mimeType ?? ''))
  if (codecs.size > 1) {
    return {
      possible: false,
      copyRatio: 0,
      segments: [{ start: options.startTime, end, mode: 'render', reason: 'incompatible sources' }],
      message: 'Mixed incompatible sources fall back to full rendering.',
    }
  }

  const segments: SmartSegment[] = []
  const ordered = [...visible].sort((a, b) => a.start - b.start)
  for (const clip of ordered) {
    const clipStart = Math.max(clip.start, options.startTime)
    const clipEnd = Math.min(clip.start + clip.duration, end)
    if (clipEnd <= clipStart) continue
    const reason = clipNeedsRender(clip)
    const asset = clip.assetId ? assets.get(clip.assetId) : undefined
    const sizeMismatch = Boolean(asset?.width && asset?.height && (asset.width !== options.width || asset.height !== options.height))
    if (reason || sizeMismatch) {
      segments.push({ start: clipStart, end: clipEnd, mode: 'render', clipId: clip.id, reason: reason ?? 'resolution change' })
      continue
    }
    const sourceStart = clip.trimIn + (clipStart - clip.start)
    const sourceEnd = clip.trimIn + (clipEnd - clip.start)
    const gop = 1
    const copyStart = Math.ceil(sourceStart / gop) * gop === sourceStart ? clipStart : clipStart + Math.min(gop, clipEnd - clipStart)
    if (copyStart > clipStart) {
      segments.push({ start: clipStart, end: Math.min(copyStart, clipEnd), mode: 'render', clipId: clip.id, reason: 'partial GOP at cut' })
    }
    if (clipEnd - 1e-4 > copyStart) {
      const copyEnd = sourceEnd === Math.floor(sourceEnd) ? clipEnd : Math.max(copyStart, clipEnd - Math.min(gop, clipEnd - copyStart))
      if (copyEnd > copyStart) {
        segments.push({ start: copyStart, end: copyEnd, mode: 'copy', clipId: clip.id, reason: 'unchanged GOP' })
      }
      if (clipEnd > copyEnd) {
        segments.push({ start: copyEnd, end: clipEnd, mode: 'render', clipId: clip.id, reason: 'partial GOP at cut' })
      }
    }
  }

  const copyDuration = segments.filter((segment) => segment.mode === 'copy').reduce((sum, segment) => sum + (segment.end - segment.start), 0)
  const total = Math.max(0.001, options.duration)
  const copyRatio = copyDuration / total
  return {
    possible: copyRatio > 0,
    copyRatio,
    segments,
    message: copyRatio > 0
      ? `Smart export can copy ${Math.round(copyRatio * 100)}% of the video.`
      : 'Smart export fell back to a full render.',
  }
}

export function rewriteCopiedTimestamp(sourceUs: number, sourceOriginUs: number, outputOriginUs: number): number {
  return outputOriginUs + (sourceUs - sourceOriginUs)
}
