import { drawDemoFrame } from './demo'
import { effectiveOpacity } from './fade'
import { resolvedClip } from './keyframes'
import { clipCrop, clipFit, clipRotation, clipScale, fittedRect, sourceTimeForClip } from './transform'
import { activeTransitionAt } from './transitions'
import { clipDenoise, denoiseActive, denoiseClipImage } from './videoDenoise'
import { prepareClipFrame, stabilizeDrawOffset, type NeighborFrames } from './clipVisualFx'
import { blendComposite, processClipImage } from './clipProcess'
import { lookActive, sanitizeBackground, sanitizeLook, type CanvasBackground } from './clipLook'
import type { MediaAsset, TimelineClip, TimelineTransition, Track } from '../types'

export type DrawContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type FrameSource = CanvasImageSource & { displayWidth?: number; displayHeight?: number; videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }

export interface CompareView {
  enabled: boolean
  mode: 'split' | 'toggle'
  split: number
  showOriginal: boolean
  clipId: string | null
}

export interface ComposeOptions {
  transitions?: TimelineTransition[]
  transparent?: boolean
  neighbors?: Map<string, NeighborFrames>
  playheadHint?: number
  background?: CanvasBackground
  compare?: CompareView
}

function sourceSize(source: FrameSource): { width: number; height: number } {
  const width = source.displayWidth ?? source.videoWidth ?? source.naturalWidth ?? source.width ?? 0
  const height = source.displayHeight ?? source.videoHeight ?? source.naturalHeight ?? source.height ?? 0
  return { width: Number(width) || 0, height: Number(height) || 0 }
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: DrawContext } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    return { canvas, ctx }
  }
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  return { canvas, ctx }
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
  const scale = clipScale(clip)
  const rotation = (clipRotation(clip) * Math.PI) / 180
  const cx = (clip.x ?? 0.5) * width
  const cy = (clip.y ?? 0.5) * height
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

function sourceForClip(
  clip: TimelineClip,
  assets: Map<string, MediaAsset>,
  frames: Map<string, FrameSource>,
  images: Map<string, FrameSource>,
): FrameSource | null {
  if (clip.kind === 'generated' || clip.kind === 'adjustment') return null
  const asset = clip.assetId ? assets.get(clip.assetId) : undefined
  if (!asset) return null
  if (clip.kind === 'video') return frames.get(clip.id) ?? null
  if (clip.kind === 'image') return images.get(asset.id) ?? null
  return null
}

function paintClipLayer(
  clip: TimelineClip,
  assets: Map<string, MediaAsset>,
  playhead: number,
  width: number,
  height: number,
  frames: Map<string, FrameSource>,
  images: Map<string, FrameSource>,
  skipLook: boolean,
  neighbors?: Map<string, NeighborFrames>,
): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: DrawContext } | null {
  const layer = makeCanvas(width, height)
  if (!layer) return null
  layer.ctx.clearRect(0, 0, width, height)
  if (clip.kind === 'generated') {
    drawDemoFrame(layer.ctx, sourceTimeForClip(clip, Math.min(Math.max(playhead, clip.start), clip.start + clip.duration - 1e-4)), width, height)
  } else {
    const source = sourceForClip(clip, assets, frames, images)
    if (!source) {
      if (clip.kind === 'video') {
        layer.ctx.fillStyle = '#111827'
        layer.ctx.fillRect(0, 0, width, height)
      }
      return layer
    }
    drawTransformed(layer.ctx, prepareClipFrame(clip, source, neighbors?.get(clip.id)), clip, width, height, playhead)
  }
  const look = skipLook ? undefined : sanitizeLook(clip.look)
  const denoise = clipDenoise(clip)
  const needsPixels = denoiseActive(denoise) || lookActive(look)
  if (!needsPixels) return layer
  const image = layer.ctx.getImageData(0, 0, width, height)
  const processed = processClipImage(image, look, denoiseActive(denoise) ? (pixels) => denoiseClipImage(pixels, denoise) : undefined)
  layer.ctx.putImageData(processed, 0, 0)
  return layer
}

function drawBackground(
  ctx: DrawContext,
  width: number,
  height: number,
  background: CanvasBackground,
  clips: TimelineClip[],
  assets: Map<string, MediaAsset>,
  playhead: number,
  frames: Map<string, FrameSource>,
  images: Map<string, FrameSource>,
  tracks: Track[],
): void {
  if (background.mode === 'color') {
    ctx.fillStyle = background.color
    ctx.fillRect(0, 0, width, height)
    return
  }
  if (background.mode === 'image' && background.imageAssetId) {
    const image = images.get(background.imageAssetId)
    if (image) {
      const size = sourceSize(image)
      const rect = fittedRect(size.width, size.height, width, height, 'fill')
      ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h)
      return
    }
  }
  if (background.mode === 'blur') {
    const hidden = new Set(tracks.filter((track) => track.hidden).map((track) => track.id))
    const base = clips.find((clip) => (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated') && !hidden.has(clip.trackId) && playhead >= clip.start && playhead < clip.start + clip.duration)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, width, height)
    if (!base) return
    const smallW = Math.max(16, Math.round(width / 8))
    const smallH = Math.max(16, Math.round(height / 8))
    const small = makeCanvas(smallW, smallH)
    if (!small) return
    if (base.kind === 'generated') drawDemoFrame(small.ctx, sourceTimeForClip(base, playhead), smallW, smallH)
    else {
      const source = sourceForClip(base, assets, frames, images)
      if (source) {
        const size = sourceSize(source)
        const rect = fittedRect(size.width, size.height, smallW, smallH, 'fill')
        small.ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h)
      }
    }
    const image = small.ctx.getImageData(0, 0, smallW, smallH)
    const radius = Math.max(1, Math.round(1 + background.blur * 4))
    const copy = new Uint8ClampedArray(image.data)
    for (let y = 0; y < smallH; y += 1) {
      for (let x = 0; x < smallW; x += 1) {
        let r = 0
        let g = 0
        let b = 0
        let n = 0
        for (let oy = -radius; oy <= radius; oy += 1) {
          for (let ox = -radius; ox <= radius; ox += 1) {
            const xx = Math.min(smallW - 1, Math.max(0, x + ox))
            const yy = Math.min(smallH - 1, Math.max(0, y + oy))
            const i = (yy * smallW + xx) * 4
            r += copy[i]
            g += copy[i + 1]
            b += copy[i + 2]
            n += 1
          }
        }
        const i = (y * smallW + x) * 4
        image.data[i] = r / n
        image.data[i + 1] = g / n
        image.data[i + 2] = b / n
      }
    }
    small.ctx.putImageData(image, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(small.canvas, 0, 0, width, height)
    return
  }
  ctx.fillStyle = '#05060a'
  ctx.fillRect(0, 0, width, height)
}

function compositeLayer(
  ctx: DrawContext,
  layer: HTMLCanvasElement | OffscreenCanvas,
  clip: TimelineClip,
  playhead: number,
): void {
  const look = sanitizeLook(clip.look)
  ctx.save()
  ctx.globalAlpha = effectiveOpacity(clip, playhead)
  ctx.globalCompositeOperation = blendComposite(look?.blendMode)
  if (look?.style && look.style.shadowOpacity > 0) {
    ctx.shadowColor = look.style.shadowColor
    ctx.shadowBlur = look.style.shadowBlur * Math.min(ctx.canvas.width, ctx.canvas.height)
    ctx.shadowOffsetX = look.style.shadowX * ctx.canvas.width
    ctx.shadowOffsetY = look.style.shadowY * ctx.canvas.height
    ctx.globalAlpha = effectiveOpacity(clip, playhead) * look.style.shadowOpacity
    ctx.drawImage(layer, 0, 0)
    ctx.shadowColor = 'transparent'
    ctx.globalAlpha = effectiveOpacity(clip, playhead)
  }
  ctx.drawImage(layer, 0, 0)
  ctx.restore()
}

function applyAdjustment(ctx: DrawContext, clip: TimelineClip, width: number, height: number): void {
  const look = sanitizeLook(clip.look)
  const denoise = clipDenoise(clip)
  if (!lookActive(look) && !denoiseActive(denoise)) return
  const image = ctx.getImageData(0, 0, width, height)
  const processed = processClipImage(image, look, denoiseActive(denoise) ? (pixels) => denoiseClipImage(pixels, denoise) : undefined)
  ctx.putImageData(processed, 0, 0)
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
  const background = sanitizeBackground(options.background)
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  if (options.transparent) ctx.clearRect(0, 0, width, height)
  else drawBackground(ctx, width, height, background, clips, assetMap, playhead, frames, images, tracks)

  const hidden = new Set(tracks.filter((track) => track.hidden).map((track) => track.id))
  const order = new Map(tracks.map((track, index) => [track.id, index]))
  const visualClips = clips
    .filter((clip) => (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' || clip.kind === 'adjustment') && !hidden.has(clip.trackId))
    .sort((a, b) => (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.start - b.start)

  const compare = options.compare
  const drawn = new Set<string>()
  for (const raw of visualClips) {
    if (drawn.has(raw.id)) continue
    const hit = activeTransitionAt(options.transitions, clips, playhead, raw.trackId)
    if (hit && (hit.left.id === raw.id || hit.right.id === raw.id)) {
      const left = resolvedClip(hit.left, Math.min(playhead, hit.left.start + hit.left.duration - 1e-4))
      const right = resolvedClip(hit.right, Math.max(playhead, hit.right.start))
      const t = hit.progress
      const skipLeft = Boolean(compare?.enabled && compare.showOriginal && compare.clipId === left.id)
      const skipRight = Boolean(compare?.enabled && compare.showOriginal && compare.clipId === right.id)
      const leftLayer = paintClipLayer(left, assetMap, playhead, width, height, frames, images, skipLeft, options.neighbors)
      const rightLayer = paintClipLayer(right, assetMap, playhead, width, height, frames, images, skipRight, options.neighbors)
      ctx.save()
      if (hit.transition.type === 'dip') {
        if (t < 0.5 && leftLayer) {
          ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4)) * (1 - t * 2)
          ctx.drawImage(leftLayer.canvas, 0, 0)
        } else if (rightLayer) {
          ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start)) * ((t - 0.5) * 2)
          ctx.drawImage(rightLayer.canvas, 0, 0)
        }
      } else if (hit.transition.type === 'wipe') {
        if (leftLayer) {
          ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4))
          ctx.drawImage(leftLayer.canvas, 0, 0)
        }
        ctx.beginPath()
        ctx.rect(0, 0, width * t, height)
        ctx.clip()
        if (rightLayer) {
          ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start))
          ctx.drawImage(rightLayer.canvas, 0, 0)
        }
      } else if (hit.transition.type === 'slide') {
        if (leftLayer) {
          ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4))
          ctx.drawImage(leftLayer.canvas, -width * t, 0)
        }
        if (rightLayer) {
          ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start))
          ctx.drawImage(rightLayer.canvas, width * (1 - t), 0)
        }
      } else {
        if (leftLayer) {
          ctx.globalAlpha = effectiveOpacity(left, Math.min(playhead, left.start + left.duration - 1e-4)) * (1 - t)
          ctx.drawImage(leftLayer.canvas, 0, 0)
        }
        if (rightLayer) {
          ctx.globalAlpha = effectiveOpacity(right, Math.max(playhead, right.start)) * t
          ctx.drawImage(rightLayer.canvas, 0, 0)
        }
      }
      ctx.restore()
      drawn.add(hit.left.id)
      drawn.add(hit.right.id)
      continue
    }

    if (!clipVisible(raw, playhead, options.transitions, clips)) continue
    const clip = resolvedClip(raw, playhead)
    if (clip.kind === 'adjustment') {
      applyAdjustment(ctx, clip, width, height)
      drawn.add(raw.id)
      continue
    }
    const processed = paintClipLayer(clip, assetMap, playhead, width, height, frames, images, Boolean(compare?.enabled && compare.showOriginal && compare.clipId === clip.id), options.neighbors)
    if (!processed) continue
    if (compare?.enabled && compare.mode === 'split' && compare.clipId === clip.id && !compare.showOriginal) {
      const original = paintClipLayer(clip, assetMap, playhead, width, height, frames, images, true, options.neighbors)
      compositeLayer(ctx, processed.canvas, clip, playhead)
      if (original) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, width * Math.min(1, Math.max(0, compare.split)), height)
        ctx.clip()
        compositeLayer(ctx, original.canvas, clip, playhead)
        ctx.restore()
      }
    } else {
      compositeLayer(ctx, processed.canvas, clip, playhead)
    }
    drawn.add(raw.id)
  }

  if (compare?.enabled && compare.mode === 'split') {
    const x = width * Math.min(1, Math.max(0, compare.split))
    ctx.save()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(2, width / 480)
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
    ctx.restore()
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
    const look = sanitizeLook(clip.look)

    ctx.save()
    ctx.globalAlpha = effectiveOpacity(clip, playhead)
    ctx.globalCompositeOperation = blendComposite(look?.blendMode)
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
