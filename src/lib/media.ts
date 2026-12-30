import { createId } from './ids'
import { saveMediaBlob } from './idb'
import { readWebmDurationSeconds, resolveHtmlMediaDuration } from './mediaDuration'
import { detectKind } from './mime'
import { chooseDecodePath, unsupportedMediaMessage } from './codecSupport'
import { demuxMedia } from './demux/demuxMedia'
import { probeMediaBytes } from './mediaProbe'
import { DEFAULT_IMAGE_DURATION, type MediaAsset, type MediaKind } from '../types'

function waitForEvent(
  target: EventTarget,
  event: string,
  errorEvent = 'error',
  timeoutMs = 15_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error(`Timed out loading media (${event})`))
    }, timeoutMs)
    const onSuccess = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error(`Failed to load media (${event})`))
    }
    const cleanup = () => {
      window.clearTimeout(timer)
      target.removeEventListener(event, onSuccess)
      target.removeEventListener(errorEvent, onError)
    }
    target.addEventListener(event, onSuccess, { once: true })
    target.addEventListener(errorEvent, onError, { once: true })
  })
}

async function probeChannelCount(blob: Blob): Promise<number | undefined> {
  if (typeof AudioContext === 'undefined') return undefined
  const ctx = new AudioContext()
  try {
    const buffer = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
    return buffer.numberOfChannels
  } catch {
    return undefined
  } finally {
    void ctx.close().catch(() => undefined)
  }
}

async function containerDurationOf(blob: Blob): Promise<number | null> {
  const type = blob.type.toLowerCase()
  if (!type.includes('webm') && !type.includes('matroska')) return null
  try {
    return readWebmDurationSeconds(await blob.arrayBuffer())
  } catch {
    return null
  }
}

async function probeVideo(
  url: string,
  blob: Blob,
): Promise<{ duration: number; width: number; height: number }> {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  video.src = url
  try {
    await waitForEvent(video, 'loadedmetadata')
    const duration = await resolveHtmlMediaDuration(video, await containerDurationOf(blob))
    return { duration, width: video.videoWidth, height: video.videoHeight }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

async function probeAudio(url: string, blob: Blob): Promise<{ duration: number }> {
  const audio = document.createElement('audio')
  audio.preload = 'auto'
  audio.src = url
  try {
    await waitForEvent(audio, 'loadedmetadata')
    return { duration: await resolveHtmlMediaDuration(audio, await containerDurationOf(blob)) }
  } finally {
    audio.removeAttribute('src')
    audio.load()
  }
}

async function probeImage(url: string): Promise<{ width: number; height: number }> {
  const image = new Image()
  image.src = url
  await waitForEvent(image, 'load')
  return { width: image.naturalWidth, height: image.naturalHeight }
}

export async function importMediaFile(file: File): Promise<MediaAsset> {
  const kind = detectKind(file)
  if (!kind) {
    throw new Error(`Unsupported file type: ${file.name}`)
  }

  const objectUrl = URL.createObjectURL(file)
  const id = createId('asset')
  let duration = DEFAULT_IMAGE_DURATION
  let width: number | undefined
  let height: number | undefined
  let channelCount: number | undefined
  let rotation: number | undefined
  let frameRate: number | undefined
  let videoCodec: string | undefined
  let audioCodec: string | undefined

  try {
    if (kind === 'video' || kind === 'audio') {
      try {
        const bytes = await file.arrayBuffer()
        const probed = probeMediaBytes(bytes, file.type)
        const videoTrack = probed.tracks.find((track) => track.kind === 'video')
        const audioTrack = probed.tracks.find((track) => track.kind === 'audio')
        if (probed.durationSec > 0) duration = Math.max(probed.durationSec, 0.1)
        if (videoTrack?.width) width = videoTrack.width
        if (videoTrack?.height) height = videoTrack.height
        rotation = probed.rotation || videoTrack?.rotation
        frameRate = videoTrack?.frameRate
        videoCodec = videoTrack?.codec
        audioCodec = audioTrack?.codec
        if (audioTrack?.channelCount) channelCount = audioTrack.channelCount
        const demuxed = demuxMedia(bytes, file.type)
        const codec = kind === 'video' ? demuxed.video?.codec ?? demuxed.audio?.codec : demuxed.audio?.codec
        const path = await chooseDecodePath({
          kind,
          mimeType: file.type || fallbackMime(kind),
          codec,
        })
        if (path === 'unsupported') {
          throw new Error(unsupportedMediaMessage(file.name, codec ?? null, kind))
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('cannot decode')) throw error
        // Containers we cannot demux still go through the media element probe.
      }
    }

    if (kind === 'video') {
      const meta = await probeVideo(objectUrl, file)
      if (!(duration > DEFAULT_IMAGE_DURATION)) duration = Math.max(meta.duration, 0.1)
      width = width ?? meta.width
      height = height ?? meta.height
      if (rotation === 90 || rotation === 270) {
        const swapped = width
        width = height
        height = swapped
      }
    } else if (kind === 'audio') {
      const meta = await probeAudio(objectUrl, file)
      if (!(duration > DEFAULT_IMAGE_DURATION)) duration = Math.max(meta.duration, 0.1)
    } else {
      const meta = await probeImage(objectUrl)
      width = meta.width
      height = meta.height
    }

    if (kind !== 'image') {
      channelCount = await probeChannelCount(file)
    }

    await saveMediaBlob({
      id,
      blob: file,
      name: file.name,
      mimeType: file.type || fallbackMime(kind),
    })
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw error
  }

  return {
    id,
    name: file.name,
    kind,
    mimeType: file.type || fallbackMime(kind),
    duration,
    width,
    height,
    channelCount,
    objectUrl,
    size: file.size,
    rotation,
    frameRate,
    videoCodec,
    audioCodec,
  }
}

export async function importMediaBlob(
  blob: Blob,
  name: string,
  kind: MediaKind,
): Promise<MediaAsset> {
  const file = new File([blob], name, { type: blob.type || fallbackMime(kind) })
  return importMediaFile(file)
}

function fallbackMime(kind: MediaKind): string {
  if (kind === 'video') return 'video/webm'
  if (kind === 'audio') return 'audio/wav'
  return 'image/png'
}
