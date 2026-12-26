import { MediaRuntime } from '../engine/runtime'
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

interface AudioMixHandle {
  tracks: MediaStreamTrack[]
  cleanup: () => void
}

async function createMixedAudioTracks(elements: HTMLMediaElement[]): Promise<AudioMixHandle> {
  if (elements.length === 0) {
    return { tracks: [], cleanup: () => undefined }
  }

  if (typeof AudioContext !== 'undefined') {
    try {
      const audioCtx = new AudioContext()
      await audioCtx.resume().catch(() => undefined)
      const destination = audioCtx.createMediaStreamDestination()
      const sources: MediaElementAudioSourceNode[] = []

      for (const element of elements) {
        try {
          const source = audioCtx.createMediaElementSource(element)
          source.connect(destination)
          sources.push(source)
        } catch {
          // Skip elements that cannot be connected to Web Audio.
        }
      }

      if (sources.length > 0) {
        const tracks = destination.stream.getAudioTracks()
        return {
          tracks,
          cleanup: () => {
            for (const source of sources) {
              try {
                source.disconnect()
              } catch {
                // Ignore disconnect errors.
              }
            }
            for (const track of tracks) track.stop()
            void audioCtx.close().catch(() => undefined)
          },
        }
      }
      void audioCtx.close().catch(() => undefined)
    } catch {
      // Fall back to captureStream below.
    }
  }

  const tracks: MediaStreamTrack[] = []
  for (const element of elements) {
    const capture = (
      element as HTMLMediaElement & {
        captureStream?: () => MediaStream
        mozCaptureStream?: () => MediaStream
      }
    )
    const fn = capture.captureStream ?? capture.mozCaptureStream
    if (typeof fn !== 'function') continue
    try {
      const stream = fn.call(element)
      const audioTrack = stream.getAudioTracks()[0]
      if (audioTrack) {
        tracks.push(audioTrack)
        break
      }
    } catch {
      // Some browsers expose captureStream only after playback starts.
    }
  }

  return {
    tracks,
    cleanup: () => {
      for (const track of tracks) track.stop()
    },
  }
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
  const exportRuntime = new MediaRuntime()
  let canvasStream: MediaStream | null = null
  let audioMix: AudioMixHandle = { tracks: [], cleanup: () => undefined }
  let recorder: MediaRecorder | null = null

  try {
    exportRuntime.sync(options.clips, options.assets, 0, false, options.volume, options.muted)
    audioMix = await createMixedAudioTracks(exportRuntime.getMediaElements())
    exportRuntime.sync(options.clips, options.assets, 0, true, options.volume, options.muted)

    canvasStream = canvas.captureStream(30)
    const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...audioMix.tracks])

    recorder = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: 6_000_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }

    const finished = new Promise<Blob>((resolve, reject) => {
      if (!recorder) return
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
      recorder.onerror = () => reject(new Error('Export recorder failed'))
    })

    recorder.start(100)

    const started = performance.now()
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const playhead = Math.min(duration, (now - started) / 1000)
        exportRuntime.sync(
          options.clips,
          options.assets,
          playhead,
          true,
          options.volume,
          options.muted,
        )
        exportRuntime.draw(
          ctx,
          options.clips,
          options.assets,
          playhead,
          options.width,
          options.height,
        )
        options.onProgress(playhead / duration)
        if (playhead < duration) {
          requestAnimationFrame(tick)
        } else {
          resolve()
        }
      }
      requestAnimationFrame(tick)
    })

    exportRuntime.sync(options.clips, options.assets, duration, false, options.volume, options.muted)
    recorder.stop()
    const blob = await finished
    const filename = `kdcut-export.${extensionForMime(mimeType)}`
    return { blob, filename }
  } finally {
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        // Ignore stop errors during cleanup.
      }
    }
    canvasStream?.getTracks().forEach((track) => track.stop())
    audioMix.cleanup()
    exportRuntime.dispose()
  }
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
