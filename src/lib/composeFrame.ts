import { drawDemoFrame } from './demo'
import { effectiveOpacity } from './fade'
import { clipCrop, clipFit, clipRotation, clipScale, fittedRect, sourceTimeForClip } from './transform'
import type { MediaAsset, TimelineClip, Track } from '../types'

export type DrawContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type FrameSource = CanvasImageSource & { displayWidth?: number; displayHeight?: number; videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }

function sourceSize(source: FrameSource): { width: number; height: number } {
  const width = source.displayWidth ?? source.videoWidth ?? source.naturalWidth ?? source.width ?? 0
  const height = source.displayHeight ?? source.videoHeight ?? source.naturalHeight ?? source.height ?? 0
  return { width: Number(width) || 0, height: Number(height) || 0 }
}

function drawTransformed(
  ctx: DrawContext,
  source: FrameSource,
  clip: TimelineClip,
  width: number,
  height: number,
): void {
  const size = sourceSize(source)
  if (size.width <= 0 || size.height <= 0) return
  const crop = clipCrop(clip)
  const sx = crop.x * size.width
  const sy = crop.y * size.height
  const sw = crop.w * size.width
  const sh = crop.h * size.height
  const rect = fittedRect(sw, sh, width, height, clipFit(clip))
  const scale = clipScale(clip)
  const rotation = (clipRotation(clip) * Math.PI) / 180
  const cx = (clip.x ?? 0.5) * width
  const cy = (clip.y ?? 0.5) * height
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rotation)
  ctx.scale(scale, scale)
  ctx.drawImage(source, sx, sy, sw, sh, rect.x - width / 2, rect.y - height / 2, rect.w, rect.h)
  ctx.restore()
}

export function composeTimelineFrame(
  ctx: DrawContext,
  clips: TimelineClip[],
  assets: MediaAsset[],
  playhead: number,
  width: number,
  height: number,
  tracks: Track[],
  frames: Map<string, FrameSource>,
  images: Map<string, FrameSource>,
): void {
  ctx.fillStyle = '#05060a'
  ctx.fillRect(0, 0, width, height)

  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  const hidden = new Set(tracks.filter((track) => track.hidden).map((track) => track.id))
  const order = new Map(tracks.map((track, index) => [track.id, index]))
  const visualClips = clips
    .filter((clip) => (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated') && !hidden.has(clip.trackId))
    .sort((a, b) => (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.start - b.start)

  for (const clip of visualClips) {
    if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
    ctx.save()
    ctx.globalAlpha = effectiveOpacity(clip, playhead)

    if (clip.kind === 'generated') {
      drawDemoFrame(ctx, sourceTimeForClip(clip, playhead), width, height)
      ctx.restore()
      continue
    }

    const asset = clip.assetId ? assetMap.get(clip.assetId) : undefined
    if (!asset) {
      ctx.restore()
      continue
    }

    if (clip.kind === 'video') {
      const frame = frames.get(clip.id)
      if (frame) drawTransformed(ctx, frame, clip, width, height)
      else {
        ctx.fillStyle = '#111827'
        ctx.fillRect(0, 0, width, height)
      }
    }

    if (clip.kind === 'image') {
      const image = images.get(asset.id)
      if (image) drawTransformed(ctx, image, clip, width, height)
    }

    ctx.restore()
  }

  const textClips = clips.filter((clip) => clip.kind === 'text' && !hidden.has(clip.trackId))
  for (const clip of textClips) {
    if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
    const text = clip.text ?? 'Text'
    const fontSize = clip.fontSize ?? 48
    const x = (clip.x ?? 0.5) * width
    const y = (clip.y ?? 0.82) * height
    const lines = text.split('\n')
    const lineHeight = fontSize * 1.2
    const startY = y - ((lines.length - 1) * lineHeight) / 2

    ctx.save()
    ctx.globalAlpha = effectiveOpacity(clip, playhead)
    ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = Math.max(4, fontSize / 12)
    ctx.strokeStyle = 'rgba(0,0,0,0.65)'
    ctx.fillStyle = clip.color ?? '#ffffff'
    for (let i = 0; i < lines.length; i += 1) {
      const lineY = startY + i * lineHeight
      ctx.strokeText(lines[i], x, lineY)
      ctx.fillText(lines[i], x, lineY)
    }
    ctx.restore()
  }
}
