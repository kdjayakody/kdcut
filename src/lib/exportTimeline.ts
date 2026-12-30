import { MediaRuntime, mediaRuntime } from '../engine/runtime'
import { canUseWebCodecsExport, type ExportContainer } from './codecSupport'
import { extensionForMime, pickRecorderMimeType } from './mime'
import { formatTimecode } from './time'
import { exportTimelineWebCodecs } from './webcodecsExport'
import { runExportInWorker } from './exportWorkerClient'
import { finalizeRecordedWebm } from './webmFinalize'
import type { MediaAsset, TimelineClip } from '../types'

export type FrameFormat = 'png' | 'jpeg'

export interface ExportFrameOptions {
  projectName: string
  clips: TimelineClip[]
  assets: MediaAsset[]
  playhead: number
  width: number
  height: number
  volume: number
  muted: boolean
  tracks?: import('../types').Track[]
  format: FrameFormat
  runtime?: Pick<MediaRuntime, 'sync' | 'waitForFrame' | 'draw'>
}

export interface ExportOptions {
  clips: TimelineClip[]
  assets: MediaAsset[]
  width: number
  height: number
  duration: number
  volume: number
  muted: boolean
  tracks?: import('../types').Track[]
  transitions?: import('../types').TimelineTransition[]
  transparent?: boolean
  frameRate?: number
  startTime?: number
  videoBitsPerSecond?: number
  fileName?: string
  container?: ExportContainer
  signal?: AbortSignal
  targetBytes?: number
  exportTargetId?: string
  onProgress: (progress: number) => void
}

interface AudioMixHandle {
  tracks: MediaStreamTrack[]
  cleanup: () => void
}

export async function resumeAudioContext(
  audioCtx: Pick<AudioContext, 'resume' | 'state'>,
  timeoutMs = 1200,
): Promise<boolean> {
  if (audioCtx.state === 'running') return true
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      audioCtx.resume().then(() => undefined).catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
  return (audioCtx.state as AudioContextState) === 'running'
}

async function createMixedAudioTracks(elements: HTMLMediaElement[]): Promise<AudioMixHandle> {
  if (elements.length === 0) {
    return { tracks: [], cleanup: () => undefined }
  }

  if (typeof AudioContext !== 'undefined') {
    try {
      const audioCtx = new AudioContext()
      const resumed = await resumeAudioContext(audioCtx)
      if (!resumed) {
        void audioCtx.close().catch(() => undefined)
      } else {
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
      }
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

async function exportTimelineMediaRecorder(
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

  if (options.signal?.aborted) throw new Error('Export cancelled')
  const startTime = Math.max(0, options.startTime ?? 0)
  const duration = Math.max(options.duration, 0.1)
  const frameRate = options.frameRate ?? 30
  const exportRuntime = new MediaRuntime()
  let canvasStream: MediaStream | null = null
  let audioMix: AudioMixHandle = { tracks: [], cleanup: () => undefined }
  let recorder: MediaRecorder | null = null

  try {
    exportRuntime.setComposeOptions({ transparent: options.transparent, transitions: options.transitions })
    exportRuntime.sync(options.clips, options.assets, startTime, false, options.volume, options.muted, 1, options.tracks ?? [], options.transitions ?? [])
    await exportRuntime.waitForFrame(options.clips, options.assets, startTime)
    // Draw once so reversed clips have a decoded frame cached before playback starts seeking.
    exportRuntime.draw(ctx, options.clips, options.assets, startTime, options.width, options.height, options.tracks ?? [], undefined, { transitions: options.transitions, transparent: options.transparent })
    const mixedTracks = await exportRuntime.captureMixedAudio()
    audioMix = mixedTracks.length > 0
      ? { tracks: mixedTracks, cleanup: () => undefined }
      : await createMixedAudioTracks(exportRuntime.getMediaElements())
    exportRuntime.sync(options.clips, options.assets, startTime, true, options.volume, options.muted, 1, options.tracks ?? [], options.transitions ?? [])

    canvasStream = canvas.captureStream(Math.max(1, Math.round(frameRate)))
    const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...audioMix.tracks])

    recorder = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: options.videoBitsPerSecond ?? 6_000_000 })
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
    await new Promise<void>((resolve, reject) => {
      const tick = (now: number) => {
        if (options.signal?.aborted) {
          reject(new Error('Export cancelled'))
          return
        }
        const playhead = Math.min(startTime + duration, startTime + (now - started) / 1000)
        exportRuntime.sync(
          options.clips,
          options.assets,
          playhead,
          true,
          options.volume,
          options.muted,
          1,
          options.tracks ?? [],
          options.transitions ?? [],
        )
        exportRuntime.draw(
          ctx,
          options.clips,
          options.assets,
          playhead,
          options.width,
          options.height,
          options.tracks ?? [],
          undefined,
          { transitions: options.transitions, transparent: options.transparent },
        )
        options.onProgress((playhead - startTime) / duration)
        if (playhead < startTime + duration) {
          requestAnimationFrame(tick)
        } else {
          resolve()
        }
      }
      requestAnimationFrame(tick)
    })

    exportRuntime.sync(options.clips, options.assets, startTime + duration, false, options.volume, options.muted, 1, options.tracks ?? [], options.transitions ?? [])
    recorder.stop()
    const recorded = await finished
    const blob = mimeType.includes('webm') ? await finalizeRecordedWebm(recorded, duration) : recorded
    const extension = extensionForMime(mimeType)
    const filename = options.fileName
      ? `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.${extension}`
      : `kdcut-export.${extension}`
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

async function exportTimelineOnce(
  options: ExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  const container = options.container ?? 'webm'
  // WebCodecs cannot encode alpha in current browsers and the WebM muxer writes no alpha side data,
  // so transparent WebM goes through MediaRecorder, which keeps the canvas alpha channel.
  if (options.transparent && container === 'webm') {
    const recorded = await exportTimelineMediaRecorder(options)
    if (options.fileName) {
      const extension = recorded.filename.split('.').pop() || 'webm'
      return {
        blob: recorded.blob,
        filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.${extension}`,
      }
    }
    return recorded
  }
  if (await canUseWebCodecsExport(container)) {
    try {
      return await runExportInWorker({
        clips: options.clips,
        assets: options.assets,
        tracks: options.tracks ?? [],
        transitions: options.transitions,
        transparent: options.transparent,
        width: options.width,
        height: options.height,
        duration: Math.max(options.duration, 0.1),
        startTime: Math.max(0, options.startTime ?? 0),
        frameRate: options.frameRate ?? 30,
        volume: options.volume,
        muted: options.muted,
        container,
        videoBitsPerSecond: options.videoBitsPerSecond ?? 6_000_000,
        fileName: options.fileName,
        signal: options.signal,
        exportTargetId: options.exportTargetId,
        onProgress: options.onProgress,
      })
    } catch (error) {
      if (error instanceof Error && error.message === 'Export cancelled') throw error
      try {
        return await exportTimelineWebCodecs({
          clips: options.clips,
          assets: options.assets,
          tracks: options.tracks ?? [],
          transitions: options.transitions,
          transparent: options.transparent,
          width: options.width,
          height: options.height,
          duration: Math.max(options.duration, 0.1),
          startTime: Math.max(0, options.startTime ?? 0),
          frameRate: options.frameRate ?? 30,
          volume: options.volume,
          muted: options.muted,
          container,
          videoBitsPerSecond: options.videoBitsPerSecond ?? 6_000_000,
          fileName: options.fileName,
          signal: options.signal,
          exportTargetId: options.exportTargetId,
          onProgress: options.onProgress,
        })
      } catch (fallbackError) {
        if (fallbackError instanceof Error && fallbackError.message === 'Export cancelled') throw fallbackError
        // Fall back to the real-time MediaRecorder path when WebCodecs encoding fails.
      }
    }
  }
  const recorded = await exportTimelineMediaRecorder(options)
  if (options.fileName) {
    const extension = recorded.filename.split('.').pop() || 'webm'
    return {
      blob: recorded.blob,
      filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.${extension}`,
    }
  }
  return recorded
}

export async function exportTimeline(
  options: ExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  if (!options.targetBytes) return exportTimelineOnce(options)
  const container = options.container ?? 'webm'
  if (!(await canUseWebCodecsExport(container))) {
    throw new Error('Target file size needs WebCodecs bitrate control. Use a quality preset in this browser.')
  }
  const first = await exportTimelineOnce(options)
  if (first.blob.size <= options.targetBytes) return first
  if (options.signal?.aborted) throw new Error('Export cancelled')
  const ratio = options.targetBytes / Math.max(1, first.blob.size)
  const retryBitrate = Math.max(80_000, Math.floor((options.videoBitsPerSecond ?? 6_000_000) * ratio * 0.92))
  const second = await exportTimelineOnce({ ...options, videoBitsPerSecond: retryBitrate })
  if (second.blob.size > options.targetBytes) {
    throw new Error('The export is still larger than the target size after a lower-bitrate retry.')
  }
  return second
}

function stripControlChars(value: string): string {
  return Array.from(value, (char) => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127 ? ' ' : char
  }).join('')
}

export function buildFrameFilename(
  projectName: string,
  playhead: number,
  format: FrameFormat,
): string {
  const safeProject =
    stripControlChars(projectName)
      .trim()
      .replace(/[<>:"/\\|?*\s]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '') || 'kdcut-project'
  const safePlayhead = Number.isFinite(playhead) ? playhead : 0
  const timecode = formatTimecode(safePlayhead).replace(/:/g, '-')
  const extension = format === 'jpeg' ? 'jpg' : 'png'
  return `${safeProject}-${timecode}.${extension}`
}

export async function exportCurrentFrame(
  options: ExportFrameOptions,
): Promise<{ blob: Blob; filename: string }> {
  const canvas = document.createElement('canvas')
  canvas.width = options.width
  canvas.height = options.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  const runtime = options.runtime ?? mediaRuntime
  runtime.sync(
    options.clips,
    options.assets,
    options.playhead,
    false,
    options.volume,
    options.muted,
    1,
    options.tracks ?? [],
  )
  await runtime.waitForFrame(options.clips, options.assets, options.playhead)
  runtime.draw(
    ctx,
    options.clips,
    options.assets,
    options.playhead,
    options.width,
    options.height,
    options.tracks ?? [],
  )

  const mimeType = options.format === 'jpeg' ? 'image/jpeg' : 'image/png'
  const quality = options.format === 'jpeg' ? 0.92 : undefined

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result)
        } else {
          reject(new Error(`Could not export frame as ${options.format.toUpperCase()}.`))
        }
      },
      mimeType,
      quality,
    )
  })

  return {
    blob,
    filename: buildFrameFilename(options.projectName, options.playhead, options.format),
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
