import type { MediaAsset, TimelineClip } from '../types'
import { sourceTimeForClip } from './transform'

export interface SampledFrame {
  time: number
  data: Uint8ClampedArray
  width: number
  height: number
}

function wait(target: EventTarget, event: string, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(resolve, timeoutMs)
    const done = () => {
      globalThis.clearTimeout(timer)
      target.removeEventListener(event, done)
      resolve()
    }
    target.addEventListener(event, done, { once: true })
  })
}

export async function sampleClipFrames(
  clip: TimelineClip,
  asset: MediaAsset,
  step: number,
  maxWidth = 160,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<SampledFrame[]> {
  if (asset.kind === 'image') {
    const image = new Image()
    image.src = asset.objectUrl
    await wait(image, 'load')
    const scale = Math.min(1, maxWidth / Math.max(1, image.naturalWidth))
    const width = Math.max(8, Math.round(image.naturalWidth * scale))
    const height = Math.max(8, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return []
    ctx.drawImage(image, 0, 0, width, height)
    return [{ time: 0, data: ctx.getImageData(0, 0, width, height).data, width, height }]
  }
  const video = document.createElement('video')
  video.src = asset.objectUrl
  video.muted = true
  video.playsInline = true
  await wait(video, 'loadeddata')
  const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth))
  const width = Math.max(8, Math.round(video.videoWidth * scale))
  const height = Math.max(8, Math.round(video.videoHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  const frames: SampledFrame[] = []
  const start = clip.start
  const end = clip.start + clip.duration
  const times: number[] = []
  for (let time = start; time < end - 1e-4; time += Math.max(0.04, step)) times.push(time)
  if (times[times.length - 1] !== end - 1e-3) times.push(Math.max(start, end - 1e-3))
  for (let i = 0; i < times.length; i += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const sourceTime = Math.max(0, sourceTimeForClip(clip, times[i]))
    if (Math.abs(video.currentTime - sourceTime) > 0.001) {
      video.currentTime = sourceTime
      await wait(video, 'seeked')
    }
    ctx.drawImage(video, 0, 0, width, height)
    frames.push({ time: times[i] - clip.start, data: ctx.getImageData(0, 0, width, height).data, width, height })
    onProgress?.((i + 1) / times.length)
  }
  video.removeAttribute('src')
  video.load()
  return frames
}
