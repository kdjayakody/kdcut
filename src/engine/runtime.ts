import { drawDemoFrame } from '../lib/demo'
import type { MediaAsset, TimelineClip } from '../types'

function containRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { x: number; y: number; w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) {
    return { x: 0, y: 0, w: dstW, h: dstH }
  }
  const scale = Math.min(dstW / srcW, dstH / srcH)
  const w = srcW * scale
  const h = srcH * scale
  return { x: (dstW - w) / 2, y: (dstH - h) / 2, w, h }
}

export class MediaRuntime {
  private videos = new Map<string, HTMLVideoElement>()
  private audios = new Map<string, HTMLAudioElement>()
  private images = new Map<string, HTMLImageElement>()

  ensureAsset(asset: MediaAsset): void {
    if (asset.kind === 'video' && !this.videos.has(asset.id)) {
      const video = document.createElement('video')
      video.src = asset.objectUrl
      video.playsInline = true
      video.preload = 'auto'
      video.crossOrigin = 'anonymous'
      this.videos.set(asset.id, video)
    }
    if (asset.kind === 'audio' && !this.audios.has(asset.id)) {
      const audio = document.createElement('audio')
      audio.src = asset.objectUrl
      audio.preload = 'auto'
      this.audios.set(asset.id, audio)
    }
    if (asset.kind === 'image' && !this.images.has(asset.id)) {
      const image = new Image()
      image.src = asset.objectUrl
      this.images.set(asset.id, image)
    }
  }

  sync(
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    playing: boolean,
    masterVolume: number,
    muted: boolean,
  ): void {
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    for (const asset of assets) this.ensureAsset(asset)

    const activeMedia = new Set<string>()

    for (const clip of clips) {
      if (!clip.assetId) continue
      const asset = assetMap.get(clip.assetId)
      if (!asset) continue
      const localTime = clip.trimIn + (playhead - clip.start)
      const active = playhead >= clip.start && playhead < clip.start + clip.duration
      const volume = muted ? 0 : masterVolume * clip.volume

      if (asset.kind === 'video') {
        const video = this.videos.get(asset.id)
        if (!video) continue
        video.volume = Math.max(0, Math.min(1, volume))
        if (active) {
          activeMedia.add(`v:${asset.id}`)
          if (Math.abs(video.currentTime - localTime) > 0.18) {
            try {
              video.currentTime = Math.max(0, localTime)
            } catch {
              // Ignore seek errors while metadata is loading.
            }
          }
          if (playing && video.paused) {
            void video.play().catch(() => undefined)
          }
          if (!playing && !video.paused) video.pause()
        }
      }

      if (asset.kind === 'audio') {
        const audio = this.audios.get(asset.id)
        if (!audio) continue
        audio.volume = Math.max(0, Math.min(1, volume))
        if (active) {
          activeMedia.add(`a:${asset.id}`)
          if (Math.abs(audio.currentTime - localTime) > 0.18) {
            try {
              audio.currentTime = Math.max(0, localTime)
            } catch {
              // Ignore seek errors while metadata is loading.
            }
          }
          if (playing && audio.paused) {
            void audio.play().catch(() => undefined)
          }
          if (!playing && !audio.paused) audio.pause()
        }
      }
    }

    for (const [id, video] of this.videos) {
      if (!activeMedia.has(`v:${id}`) && !video.paused) video.pause()
    }
    for (const [id, audio] of this.audios) {
      if (!activeMedia.has(`a:${id}`) && !audio.paused) audio.pause()
    }
  }

  draw(
    ctx: CanvasRenderingContext2D,
    clips: TimelineClip[],
    assets: MediaAsset[],
    playhead: number,
    width: number,
    height: number,
  ): void {
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, width, height)

    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    const visualClips = clips
      .filter((clip) => clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated')
      .sort((a, b) => a.start - b.start)

    for (const clip of visualClips) {
      if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
      ctx.save()
      ctx.globalAlpha = clip.opacity

      if (clip.kind === 'generated') {
        drawDemoFrame(ctx, clip.trimIn + (playhead - clip.start), width, height)
        ctx.restore()
        continue
      }

      const asset = clip.assetId ? assetMap.get(clip.assetId) : undefined
      if (!asset) {
        ctx.restore()
        continue
      }

      if (clip.kind === 'video') {
        const video = this.videos.get(asset.id)
        if (video && video.readyState >= 2 && video.videoWidth > 0) {
          const rect = containRect(video.videoWidth, video.videoHeight, width, height)
          ctx.drawImage(video, rect.x, rect.y, rect.w, rect.h)
        } else {
          ctx.fillStyle = '#111827'
          ctx.fillRect(0, 0, width, height)
        }
      }

      if (clip.kind === 'image') {
        const image = this.images.get(asset.id)
        if (image && image.complete) {
          const rect = containRect(image.naturalWidth, image.naturalHeight, width, height)
          ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h)
        }
      }

      ctx.restore()
    }

    const textClips = clips.filter((clip) => clip.kind === 'text')
    for (const clip of textClips) {
      if (playhead < clip.start || playhead >= clip.start + clip.duration) continue
      const text = clip.text ?? 'Text'
      const fontSize = clip.fontSize ?? 48
      const x = (clip.x ?? 0.5) * width
      const y = (clip.y ?? 0.82) * height
      ctx.save()
      ctx.globalAlpha = clip.opacity
      ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = Math.max(4, fontSize / 12)
      ctx.strokeStyle = 'rgba(0,0,0,0.65)'
      ctx.strokeText(text, x, y)
      ctx.fillStyle = clip.color ?? '#ffffff'
      ctx.fillText(text, x, y)
      ctx.restore()
    }
  }

  getMediaElements(): Array<HTMLMediaElement> {
    return [...this.videos.values(), ...this.audios.values()]
  }

  dispose(): void {
    for (const video of this.videos.values()) {
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
    for (const audio of this.audios.values()) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    this.videos.clear()
    this.audios.clear()
    this.images.clear()
  }
}

export const mediaRuntime = new MediaRuntime()
