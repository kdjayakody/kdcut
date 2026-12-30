export interface FilmstripFrame {
  time: number
  url: string
}

const cache = new Map<string, FilmstripFrame[]>()
const pending = new Map<string, Promise<FilmstripFrame[]>>()

export function filmstripTimes(trimIn: number, trimOut: number, count: number): number[] {
  const start = Math.max(0, trimIn)
  const end = Math.max(start, trimOut)
  const slots = Math.max(1, Math.floor(count))
  if (slots === 1 || end - start < 1e-6) return [start]
  return Array.from({ length: slots }, (_, index) => start + ((end - start) * index) / (slots - 1))
}

export function filmstripCount(widthPx: number, thumbWidth = 48): number {
  return Math.max(1, Math.min(24, Math.round(widthPx / Math.max(24, thumbWidth))))
}

export function cachedFilmstrip(assetId: string): FilmstripFrame[] | undefined {
  return cache.get(assetId)
}

async function captureFrame(video: HTMLVideoElement, time: number): Promise<string | null> {
  await new Promise<void>((resolve, reject) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      resolve()
    }
    const onError = () => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      reject(new Error('seek failed'))
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.currentTime = Math.max(0, time)
  })
  const canvas = document.createElement('canvas')
  canvas.width = 80
  canvas.height = 45
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.6)
}

/** Decode a few frames from a local video URL. Import stays unblocked because callers start this lazily. */
export async function loadFilmstrip(assetId: string, objectUrl: string, duration: number): Promise<FilmstripFrame[]> {
  const existing = cache.get(assetId)
  if (existing) return existing
  const inflight = pending.get(assetId)
  if (inflight) return inflight
  const job = (async () => {
    if (typeof document === 'undefined') return []
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.src = objectUrl
    await new Promise<void>((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      video.addEventListener('error', () => reject(new Error('video load failed')), { once: true })
    })
    const times = filmstripTimes(0, Math.max(0.1, duration || video.duration || 1), 8)
    const frames: FilmstripFrame[] = []
    for (const time of times) {
      try {
        const url = await captureFrame(video, Math.min(time, Math.max(0, (video.duration || duration) - 0.05)))
        if (url) frames.push({ time, url })
      } catch {
        break
      }
    }
    video.removeAttribute('src')
    video.load()
    cache.set(assetId, frames)
    pending.delete(assetId)
    return frames
  })().catch(() => {
    pending.delete(assetId)
    return []
  })
  pending.set(assetId, job)
  return job
}

export function nearestFilmstripFrame(frames: FilmstripFrame[], time: number): FilmstripFrame | undefined {
  if (frames.length === 0) return undefined
  let best = frames[0]
  let distance = Math.abs(frames[0].time - time)
  for (const frame of frames) {
    const next = Math.abs(frame.time - time)
    if (next < distance) {
      best = frame
      distance = next
    }
  }
  return best
}
