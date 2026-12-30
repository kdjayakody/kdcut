import { blendRgba, interpolateFlow, slowMoFraction, type SlowMoMode } from './frameInterp'
import { correctionAt, type StabilizePath } from './stabilize'
import { upscaleRgba, type EnhanceScale } from './upscale'
import type { TimelineClip } from '../types'

type FrameSource = CanvasImageSource & {
  displayWidth?: number
  displayHeight?: number
  videoWidth?: number
  videoHeight?: number
  naturalWidth?: number
  naturalHeight?: number
  width?: number
  height?: number
}

export interface NeighborFrames {
  prev?: FrameSource
  next?: FrameSource
  frac: number
}

const canvasCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>()
const stabilizeCache = new Map<string, StabilizePath>()

export function rememberStabilizePath(key: string, path: StabilizePath): void {
  stabilizeCache.set(key, path)
}

export function stabilizePathFor(clip: TimelineClip): StabilizePath | undefined {
  if (!clip.stabilizeCache) return undefined
  return stabilizeCache.get(clip.stabilizeCache)
}

function sourceSize(source: FrameSource): { width: number; height: number } {
  const width = Number(source.displayWidth ?? source.videoWidth ?? source.naturalWidth ?? source.width ?? 0)
  const height = Number(source.displayHeight ?? source.videoHeight ?? source.naturalHeight ?? source.height ?? 0)
  return { width, height }
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function readSource(source: FrameSource, width: number, height: number): ImageData | null {
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

function writePixels(data: Uint8ClampedArray, width: number, height: number): FrameSource {
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return canvas as unknown as FrameSource
  const image = ctx.createImageData(width, height)
  image.data.set(data)
  ctx.putImageData(image, 0, 0)
  return canvas as unknown as FrameSource
}

export function clipEnhanceScale(clip: TimelineClip): EnhanceScale {
  return clip.enhanceScale === 2 || clip.enhanceScale === 4 ? clip.enhanceScale : 1
}

export function clipSlowMoMode(clip: TimelineClip): SlowMoMode {
  return clip.slowMoMode === 'blend' || clip.slowMoMode === 'flow' ? clip.slowMoMode : 'sample'
}

export function prepareClipFrame(
  clip: TimelineClip,
  source: FrameSource,
  neighbors?: NeighborFrames,
): FrameSource {
  const size = sourceSize(source)
  if (size.width <= 0 || size.height <= 0) return source
  let current = source
  const mode = clipSlowMoMode(clip)
  if ((mode === 'blend' || mode === 'flow') && neighbors?.next) {
    const a = readSource(source, size.width, size.height)
    const b = readSource(neighbors.next, size.width, size.height)
    if (a && b) {
      const pixels = mode === 'flow'
        ? interpolateFlow(a.data, b.data, size.width, size.height, neighbors.frac, size.width > 640 ? 12 : 8, 5)
        : blendRgba(a.data, b.data, neighbors.frac)
      current = writePixels(pixels, size.width, size.height)
    }
  }
  const scale = clipEnhanceScale(clip)
  if (scale > 1) {
    const key = `${clip.id}:${scale}:${size.width}x${size.height}`
    const pixels = readSource(current, size.width, size.height)
    if (pixels) {
      const up = upscaleRgba(pixels.data, size.width, size.height, scale)
      current = writePixels(up.data, up.width, up.height)
      canvasCache.set(key, current as HTMLCanvasElement)
    }
  }
  return current
}

export function stabilizeDrawOffset(
  clip: TimelineClip,
  playhead: number,
  width: number,
  height: number,
): { dx: number; dy: number; scale: number } {
  if (!clip.stabilize?.enabled) return { dx: 0, dy: 0, scale: 1 }
  const path = stabilizePathFor(clip)
  if (!path) {
    const crop = clip.stabilize.crop ?? 0.06
    return { dx: 0, dy: 0, scale: 1 + crop }
  }
  const local = Math.max(0, playhead - clip.start)
  const correction = correctionAt(path, local, clip.stabilize.strength ?? 0.7)
  return {
    dx: correction.dx * width,
    dy: correction.dy * height,
    scale: correction.scale,
  }
}

export function neighborTimes(sourceTime: number, frameRate: number): NeighborFrames & { t0: number; t1: number } {
  const sample = slowMoFraction(sourceTime, 1 / Math.max(1, frameRate))
  return { ...sample, frac: sample.frac }
}
