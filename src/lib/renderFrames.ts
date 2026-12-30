import { MediaRuntime } from '../engine/runtime'
import type { MediaAsset, TimelineClip, Track } from '../types'

export interface RenderFramesOptions {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  transitions?: import('../types').TimelineTransition[]
  transparent?: boolean
  width: number
  height: number
  startTime: number
  duration: number
  frameRate: number
  volume: number
  muted: boolean
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

export async function renderTimelineFrames(
  options: RenderFramesOptions,
  onFrame: (canvas: HTMLCanvasElement, index: number, time: number) => Promise<void> | void,
): Promise<number> {
  const frameRate = Math.max(1, options.frameRate)
  const frameCount = Math.max(1, Math.round(options.duration * frameRate))
  const canvas = document.createElement('canvas')
  canvas.width = options.width
  canvas.height = options.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  const runtime = new MediaRuntime()

  try {
    for (let index = 0; index < frameCount; index += 1) {
      if (options.signal?.aborted) throw new Error('Export cancelled')
      const time = options.startTime + index / frameRate
      runtime.sync(options.clips, options.assets, time, false, options.volume, options.muted, 1, options.tracks, options.transitions ?? [])
      await runtime.waitForFrame(options.clips, options.assets, time)
      runtime.draw(ctx, options.clips, options.assets, time, options.width, options.height, options.tracks, undefined, { transitions: options.transitions, transparent: options.transparent })
      await onFrame(canvas, index, time)
      options.onProgress?.((index + 1) / frameCount)
    }
  } finally {
    runtime.dispose()
  }
  return frameCount
}

export function frameFileName(prefix: string, index: number, extension: string): string {
  return `${prefix}-${String(index + 1).padStart(4, '0')}.${extension}`
}
