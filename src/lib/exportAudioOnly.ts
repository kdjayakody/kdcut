import { encodeWavBuffer } from './encodeWav'
import { extensionForAudioMime, mixTimelineAudio, pickAudioRecorderMimeType } from './mixTimelineAudio'
import type { MediaAsset, TimelineClip, Track } from '../types'

export type AudioExportFormat = 'wav' | 'compressed'

export async function exportAudioOnly(options: {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  duration: number
  startTime?: number
  volume: number
  muted: boolean
  transitions?: import('../types').TimelineTransition[]
  format: AudioExportFormat
  fileName: string
  onProgress?: (progress: number) => void
}): Promise<{ blob: Blob; filename: string }> {
  options.onProgress?.(0.1)
  const mixed = await mixTimelineAudio(options)
  options.onProgress?.(0.7)

  if (options.format === 'wav') {
    const blob = encodeWavBuffer(mixed)
    options.onProgress?.(1)
    return { blob, filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.wav` }
  }

  const mimeType = pickAudioRecorderMimeType()
  if (!mimeType || typeof AudioContext === 'undefined') {
    const blob = encodeWavBuffer(mixed)
    options.onProgress?.(1)
    return { blob, filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.wav` }
  }

  const ctx = new AudioContext()
  const dest = ctx.createMediaStreamDestination()
  const source = ctx.createBufferSource()
  source.buffer = mixed
  source.connect(dest)
  const recorder = new MediaRecorder(dest.stream, { mimeType })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
    recorder.onerror = () => reject(new Error('Audio export recorder failed'))
  })
  recorder.start()
  source.start()
  await new Promise((resolve) => {
    source.onended = resolve
    window.setTimeout(resolve, Math.ceil(mixed.duration * 1000) + 250)
  })
  recorder.stop()
  const blob = await finished
  source.disconnect()
  dest.stream.getTracks().forEach((track) => track.stop())
  void ctx.close().catch(() => undefined)
  options.onProgress?.(1)
  return {
    blob,
    filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.${extensionForAudioMime(mimeType)}`,
  }
}
