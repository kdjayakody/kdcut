import { drawDemoFrame } from './demo'
import { effectiveOpacity } from './fade'
import { resolvedClip } from './keyframes'
import { clipCrop, clipFit, clipRotation, clipScale, fittedRect, sourceTimeForClip } from './transform'
import { activeTransitionAt } from './transitions'
import { applyDenoiseToCanvas, clipDenoise, denoiseActive } from './videoDenoise'
import { prepareClipFrame, stabilizeDrawOffset, type NeighborFrames } from './clipVisualFx'
import { applyDeinterlaceToCanvas, clipDeinterlace } from './deinterlace'
import { applyToneMapToCanvas, type TransferKind } from './colorConvert'
import { framingForTarget } from './multiExport'
import type { MediaAsset, TimelineClip, TimelineTransition, Track } from '../types'

export type DrawContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type FrameSource = CanvasImageSource & { displayWidth?: number; displayHeight?: number; videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }

export interface ComposeOptions {
  transitions?: TimelineTransition[]
  transparent?: boolean
  neighbors?: Map<string, NeighborFrames>
  playheadHint?: number
  exportTargetId?: string
  sourceTransfer?: TransferKind
}

let composeFraming: { x: number; y: number; scale: number } | null = null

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
  playhead: number,
): void {
  const size = sourceSize(source)
  if (size.width <= 0 || size.height <= 0) return
  const crop = clipCrop(clip)
  const sx = crop.x * size.width
  const sy = crop.y * size.height
  const sw = crop.w * size.width
  const sh = crop.h * size.height
  const rect = fittedRect(sw, sh, width, height, clipFit(clip))
  const framing = composeFraming
  const scale = framing?.scale ?? clipScale(clip)
  const rotation = (clipRotation(clip) * Math.PI) / 180
  const cx = (framing?.x ?? clip.x ?? 0.5) * width
  const cy = (framing?.y ?? clip.y ?? 0.5) * height
  const stabilize = stabilizeDrawOffset(clip, playhead, width, height)
  ctx.save()
  ctx.translate(cx + stabilize.dx, cy + stabilize.dy)
  ctx.rotate(rotation)
  ctx.scale(scale * stabilize.scale, scale * stabilize.scale)
  ctx.drawImage(source, sx, sy, sw, sh, rect.x - width / 2, rect.y - height / 2, rect.w, rect.h)
  ctx.restore()
}

function clipVisible(clip: TimelineClip, playhead: number, transitions: TimelineTransition[] | undefined, clips: TimelineClip[]): boolean {
  if (playhead >= clip.start && playhead < clip.start + clip.duration) return true
  const hit = activeTransitionAt(transitions, clips, playhead, clip.trackId)
  return Boolean(hit && (hit.left.id === clip.id || hit.right.id === clip.id))
}

function drawClipContent(
  ctx: DrawContext,
  clip: TimelineClip,
  assets: Map<string, MediaAsset>,
  playhead: number,
  width: number,
  height: number,
  frames: Map<string, FrameSource>,
  images: Map<string, FrameSource>,
  neighbors?: Map<string, NeighborFrames>,
): void {
  if (clip.kind === 'generated') {
    drawDemoFrame(ctx, sourceTimeForClip(clip, Math.min(Math.max(playhead, clip.start), clip.start + clip.duration - 1e-4)), width, height)
    return
  }
  const asset = clip.assetId ? assets.get(clip.assetId) : undefined
  if (!asset) return
  if (clip.kind === 'video') {
    const frame = frames.get(clip.id)
    if (frame) {
      composeFraming = composeTargetId ? framingForTarget(clip, composeTargetId) : null
      drawTransformed(ctx, prepareClipFrame(clip, frame, neighbors?.get(clip.id)), clip, width, height, playhead)
      composeFraming = null
      const mode = clipDeinterlace(clip)
      if (mode !== 'off') applyDeinterlaceToCanvas(ctx, width, height, mode)
    } else {
      ctx.fillStyle = '#111827'
      ctx.fillRect(0, 0, width, height)
    }
  }
  if (clip.kind === 'image') {
    const image = images.get(asset.id)
    if (image) drawTransformed(ctx, prepareClipFrame(clip, image), clip, width, height, playhead)
  }
}

let composeTargetId: string | undefined

function applyClipDenoise(ctx: DrawContext, clip: TimelineClip, width: number, height: number): void {
  const settings = clipDenoise(clip)
  if (!denoiseActive(settings)) return
  applyDenoiseToCanvas(ctx, width, height, settings)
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
  options: ComposeOptions = {},
): void {
  composeTargetId = options.exportTargetId
  if (options.transparent) {
    ctx.clearRect(0, 0, width, height)
  } else {
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, width, height)
  }

  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  const hidden = new Set(tracks.filter((track) => track.hidden).map((track) => track.id))
  const order = new Map(tracks.map((track, index) => [track.id, index]))
  const visualClips = clips
    .filter((clip) => (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated') && !hidden.has(clip.trackId))
    .sort((a, b) => (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.start - b.start)

  const drawn = new Set<string>()
  for (const raw of visualClips) {
    if (drawn.has(raw.id)) continue
    const hit = activeTransitionAt(options.transitions, clips, playhead, raw.trackId)
    if (hit && (hit.left.id === raw.id || hit.right.id === raw.id)) {
      const left = resolvedClip(hit.left, Math.min(playhead, hit.left.start + hit.left.duration - 1e-4))
      const right = resolvedClip(hit.right, Math.max(playhead, hit.right.start))
      const t = hit.progress
      ctx.save()
      if (hit.transition.type === 'dip') {
        if (t < 0.5) {
          ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4)) * (1 - t * 2)
          drawClipContent(ctx, left, assetMap, playhead, width, height, frames, images, options.neighbors)
          applyClipDenoise(ctx, left, width, height)
        } else {
          ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start)) * ((t - 0.5) * 2)
          drawClipContent(ctx, right, assetMap, playhead, width, height, frames, images, options.neighbors)
          applyClipDenoise(ctx, right, width, height)
        }
      } else if (hit.transition.type === 'wipe') {
        ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4))
        drawClipContent(ctx, left, assetMap, playhead, width, height, frames, images, options.neighbors)
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, width * t, height)
        ctx.clip()
        ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start))
        drawClipContent(ctx, right, assetMap, playhead, width, height, frames, images, options.neighbors)
        ctx.restore()
        applyClipDenoise(ctx, t > 0.5 ? right : left, width, height)
      } else if (hit.transition.type === 'slide') {
        ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4))
        ctx.save()
        ctx.translate(-width * t, 0)
        drawClipContent(ctx, left, assetMap, playhead, width, height, frames, images, options.neighbors)
        ctx.restore()
        ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start))
        ctx.save()
        ctx.translate(width * (1 - t), 0)
        drawClipContent(ctx, right, assetMap, playhead, width, height, frames, images, options.neighbors)
        ctx.restore()
        applyClipDenoise(ctx, t > 0.5 ? right : left, width, height)
      } else {
        ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4)) * (1 - t)
        drawClipContent(ctx, left, assetMap, playhead, width, height, frames, images, options.neighbors)
        ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start)) * t
        drawClipContent(ctx, right, assetMap, playhead, width, height, frames, images, options.neighbors)
        applyClipDenoise(ctx, t > 0.5 ? right : left, width, height)
      }
      ctx.restore()
      drawn.add(hit.left.id)
      drawn.add(hit.right.id)
      continue
    }

    if (!clipVisible(raw, playhead, options.transitions, clips)) continue
    const clip = resolvedClip(raw, playhead)
    ctx.save()
    ctx.globalAlpha = effectiveOpacity(clip, playhead)
    drawClipContent(ctx, clip, assetMap, playhead, width, height, frames, images, options.neighbors)
    applyClipDenoise(ctx, clip, width, height)
    ctx.restore()
    drawn.add(raw.id)
  }

  const transfer = options.sourceTransfer ?? assets.find((asset) => asset.colorTransfer)?.colorTransfer
  if (transfer === 'hlg' || transfer === 'pq') {
    applyToneMapToCanvas(ctx, width, height, transfer)
  }

  const textClips = clips.filter((clip) => clip.kind === 'text' && !hidden.has(clip.trackId))
  for (const raw of textClips) {
    if (playhead < raw.start || playhead >= raw.start + raw.duration) continue
    const clip = resolvedClip(raw, playhead)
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
