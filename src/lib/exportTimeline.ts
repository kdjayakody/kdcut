import { mediaRuntime } from '../engine/runtime'
import { extensionForMime, pickRecorderMimeType } from './mime'
import type { MediaAsset, TimelineClip } from '../types'

export interface ExportOptions {
  clips: TimelineClip[]
  assets: MediaAsset[]
  width: number
  height: number
  duration: number
  volume: number
  muted: boolean
  onProgress: (progress: number) => void
}

function collectCapturedAudioTracks(): MediaStreamTrack[] {
  const tracks: MediaStreamTrack[] = []
  for (const element of mediaRuntime.getMediaElements()) {
    const capture = (
      element as HTMLMediaElement & { captureStream?: () => MediaStream }
    ).captureStream
    if (typeof capture !== 'function') continue
    try {
      const stream = capture.call(element)
      tracks.push(...stream.getAudioTracks())
    } catch {
      // Some browsers expose captureStream only after playback starts.
    }
  }
  return tracks
}

export async function exportTimeline(
  options: ExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  const mimeType = pickRecorderMimeType()
  if (!mimeType) {
    throw new Error('This browser cannot record video. Try Chrome, Edge, or Firefox.')
  }

  const canvas = document.createElement('canvas')
  canvas.width = options.width
  canvas.height = options.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  const duration = Math.max(options.duration, 0.1)
  mediaRuntime.sync(options.clips, options.assets, 0, true, options.volume, options.muted)

  const canvasStream = canvas.captureStream(30)
  const audioTracks = collectCapturedAudioTracks()
  const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks])

  const recorder = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: 6_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
    recorder.onerror = () => reject(new Error('Export recorder failed'))
  })

  recorder.start(100)

  const started = performance.now()
  await new Promise<void>((resolve) => {
    const tick = (now: number) => {
      const playhead = Math.min(duration, (now - started) / 1000)
      mediaRuntime.sync(
        options.clips,
        options.assets,
        playhead,
        true,
        options.volume,
        options.muted,
      )
      mediaRuntime.draw(ctx, options.clips, options.assets, playhead, options.width, options.height)
      options.onProgress(playhead / duration)
      if (playhead < duration) {
        requestAnimationFrame(tick)
      } else {
        resolve()
      }
    }
    requestAnimationFrame(tick)
  })

  mediaRuntime.sync(options.clips, options.assets, duration, false, options.volume, options.muted)
  recorder.stop()
  canvasStream.getTracks().forEach((track) => track.stop())
  const blob = await finished
  const filename = `kdcut-export.${extensionForMime(mimeType)}`
  return { blob, filename }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
