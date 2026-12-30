import type { MediaAsset } from '../types'

const cache = new Map<string, string>()
const pending = new Map<string, Promise<string | null>>()

function drawCover(source: CanvasImageSource, width: number, height: number): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 72
  const ctx = canvas.getContext('2d')
  if (!ctx || width <= 0 || height <= 0) return null
  const scale = Math.max(canvas.width / width, canvas.height / height)
  const dw = width * scale
  const dh = height * scale
  ctx.drawImage(source, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh)
  return canvas.toDataURL('image/jpeg', 0.7)
}

async function makeThumbnail(asset: MediaAsset): Promise<string | null> {
  if (asset.kind === 'image') {
    const image = new Image()
    image.src = asset.objectUrl
    await image.decode().catch(() => undefined)
    return drawCover(image, image.naturalWidth, image.naturalHeight)
  }
  if (asset.kind !== 'video') return null
  const video = document.createElement('video')
  video.src = asset.objectUrl
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('thumbnail'))
  })
  const target = Math.min(Math.max(asset.duration * 0.1, 0), Math.max(0, asset.duration - 0.05))
  if (Math.abs(video.currentTime - target) > 0.01) {
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve()
      video.currentTime = target
    })
  }
  return drawCover(video, video.videoWidth, video.videoHeight)
}

export function cachedThumbnail(assetId: string): string | undefined {
  return cache.get(assetId)
}

export function requestThumbnail(asset: MediaAsset): Promise<string | null> {
  const hit = cache.get(asset.id)
  if (hit) return Promise.resolve(hit)
  const existing = pending.get(asset.id)
  if (existing) return existing
  const job = makeThumbnail(asset)
    .then((url) => {
      if (url) cache.set(asset.id, url)
      pending.delete(asset.id)
      return url
    })
    .catch(() => {
      pending.delete(asset.id)
      return null
    })
  pending.set(asset.id, job)
  return job
}

export function forgetThumbnail(assetId: string): void {
  cache.delete(assetId)
  pending.delete(assetId)
}
