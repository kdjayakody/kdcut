import { mixTimelineAudio } from './mixTimelineAudio'
import { composeTimelineFrame, type FrameSource } from './composeFrame'
import { collectNeighborFrames } from './neighborFrames'
import { DecodeScheduler } from './decodeScheduler'
import { canUseWebCodecsExport, listExportFormats, type ExportContainer } from './codecSupport'
import { muxMp4, type Mp4AudioSample, type Mp4VideoSample } from './mux/mp4Muxer'
import { muxWebm, type MuxedAudioPacket, type MuxedFrame } from './webmMuxer'
import { loadMediaBlob } from './idb'
import type { MediaAsset, TimelineClip, Track } from '../types'

export interface WebCodecsExportOptions {
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  transitions?: import('../types').TimelineTransition[]
  transparent?: boolean
  width: number
  height: number
  duration: number
  startTime: number
  frameRate: number
  volume: number
  muted: boolean
  container: ExportContainer
  videoBitsPerSecond: number
  fileName?: string
  background?: import('./clipLook').CanvasBackground
  mixedAudio?: { sampleRate: number; channels: Float32Array[] }
  signal?: AbortSignal
  onProgress: (progress: number) => void
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Export cancelled')
}

function audioBufferFromChannels(mixed: { sampleRate: number; channels: Float32Array[] }): AudioBuffer {
  const length = mixed.channels[0]?.length ?? 1
  const sampleRate = mixed.sampleRate
  if (typeof AudioBuffer !== 'undefined') {
    const buffer = new AudioBuffer({ length, numberOfChannels: Math.max(1, mixed.channels.length), sampleRate })
    mixed.channels.forEach((channel, index) => buffer.copyToChannel(new Float32Array(channel), index))
    return buffer
  }
  throw new Error('AudioBuffer is not available')
}

async function loadImageSource(asset: MediaAsset): Promise<FrameSource | null> {
  try {
    const stored = await loadMediaBlob(asset.id)
    const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
    if (blob && typeof createImageBitmap === 'function') return await createImageBitmap(blob)
  } catch {
    return null
  }
  return null
}

function copyChunk(chunk: EncodedVideoChunk | EncodedAudioChunk): Uint8Array {
  const data = new Uint8Array(chunk.byteLength)
  chunk.copyTo(data)
  return data
}

async function encodeAudio(
  buffer: AudioBuffer,
  codec: string,
  signal?: AbortSignal,
): Promise<{ samples: Array<{ data: Uint8Array; timestampUs: number; durationUs: number }>; description?: Uint8Array }> {
  if (typeof AudioEncoder === 'undefined') return { samples: [] }
  const samples: Array<{ data: Uint8Array; timestampUs: number; durationUs: number }> = []
  let description: Uint8Array | undefined
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      samples.push({
        data: copyChunk(chunk),
        timestampUs: chunk.timestamp,
        durationUs: chunk.duration ?? Math.round((1024 / buffer.sampleRate) * 1_000_000),
      })
      const desc = meta?.decoderConfig?.description
      if (desc && !description) {
        description = desc instanceof ArrayBuffer
          ? new Uint8Array(desc)
          : ArrayBuffer.isView(desc)
            ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
            : undefined
      }
    },
    error: () => undefined,
  })
  encoder.configure({
    codec,
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    bitrate: 128_000,
  })

  const frameSize = 1024
  const channels = buffer.numberOfChannels
  for (let offset = 0; offset < buffer.length; offset += frameSize) {
    throwIfAborted(signal)
    const frames = Math.min(frameSize, buffer.length - offset)
    const planar = new Float32Array(frames * channels)
    for (let channel = 0; channel < channels; channel += 1) {
      planar.set(buffer.getChannelData(channel).subarray(offset, offset + frames), channel * frames)
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate: buffer.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset / buffer.sampleRate) * 1_000_000),
      data: planar,
    })
    encoder.encode(audioData)
    audioData.close()
  }
  await encoder.flush()
  encoder.close()
  return { samples, description }
}

export async function exportTimelineWebCodecs(
  options: WebCodecsExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  if (!(await canUseWebCodecsExport(options.container))) {
    throw new Error('WebCodecs export is not available in this browser.')
  }
  const formats = await listExportFormats()
  const format = formats.find((item) => item.container === options.container)
  if (!format?.videoCodec) throw new Error(format?.reason ?? 'This export format is not available.')

  const frameRate = Math.max(1, options.frameRate)
  const frameCount = Math.max(1, Math.round(options.duration * frameRate))
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(options.width, options.height)
    : Object.assign(document.createElement('canvas'), { width: options.width, height: options.height })
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  const scheduler = new DecodeScheduler()
  const images = new Map<string, FrameSource>()
  for (const asset of options.assets) {
    if (asset.kind === 'image') {
      const image = await loadImageSource(asset)
      if (image) images.set(asset.id, image)
    }
  }

  const videoSamples: Mp4VideoSample[] = []
  const webmFrames: MuxedFrame[] = []
  let videoDescription: Uint8Array | undefined
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = copyChunk(chunk)
      const timestampUs = chunk.timestamp
      const durationUs = chunk.duration ?? Math.round(1_000_000 / frameRate)
      videoSamples.push({
        data,
        timestampUs,
        durationUs,
        keyFrame: chunk.type === 'key',
      })
      webmFrames.push({
        timestampMs: timestampUs / 1000,
        keyFrame: chunk.type === 'key',
        data,
      })
      const desc = meta?.decoderConfig?.description
      if (desc && !videoDescription) {
        videoDescription = desc instanceof ArrayBuffer ? new Uint8Array(desc) : ArrayBuffer.isView(desc)
          ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
          : undefined
      }
    },
    error: (error) => {
      throw error
    },
  })

  const videoConfig: VideoEncoderConfig = {
    codec: format.videoCodec,
    width: options.width,
    height: options.height,
    bitrate: options.videoBitsPerSecond,
    framerate: frameRate,
  }
  if (options.container === 'mp4') videoConfig.avc = { format: 'avc' }
  videoEncoder.configure(videoConfig)

  try {
    for (let index = 0; index < frameCount; index += 1) {
      throwIfAborted(options.signal)
      const time = options.startTime + index / frameRate
      const frames = await scheduler.prepareTimeline(options.clips, options.assets, time)
      const neighbors = await collectNeighborFrames(scheduler, options.clips, options.assets, time, frameRate)
      composeTimelineFrame(
        ctx,
        options.clips,
        options.assets,
        time,
        options.width,
        options.height,
        options.tracks,
        frames,
        images,
        { transitions: options.transitions, transparent: options.transparent, neighbors, background: options.background },
      )
      const timestamp = Math.round((index / frameRate) * 1_000_000)
      const frame = new VideoFrame(canvas as CanvasImageSource, { timestamp, duration: Math.round(1_000_000 / frameRate) })
      try {
        videoEncoder.encode(frame, { keyFrame: index % Math.max(1, Math.round(frameRate * 2)) === 0 })
      } finally {
        frame.close()
      }
      options.onProgress((index + 1) / frameCount * 0.85)
      if (videoEncoder.encodeQueueSize > 8) await videoEncoder.flush()
    }
    await videoEncoder.flush()
  } finally {
    videoEncoder.close()
    scheduler.dispose()
    for (const image of images.values()) {
      if ('close' in image && typeof image.close === 'function') image.close()
    }
  }

  throwIfAborted(options.signal)
  const mixed = options.mixedAudio
    ? audioBufferFromChannels(options.mixedAudio)
    : await mixTimelineAudio({
      clips: options.clips,
      assets: options.assets,
      tracks: options.tracks,
      duration: options.duration,
      startTime: options.startTime,
      volume: options.volume,
      muted: options.muted,
      transitions: options.transitions,
    })
  options.onProgress(0.9)

  const audioCodec = format.audioCodec
  const encodedAudio = audioCodec ? await encodeAudio(mixed, audioCodec, options.signal) : { samples: [] }
  const durationMs = (frameCount / frameRate) * 1000
  const extension = options.container
  const filename = options.fileName
    ? `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.${extension}`
    : `kdcut-export.${extension}`

  if (options.container === 'mp4') {
    const audioSamples: Mp4AudioSample[] = encodedAudio.samples
    const blob = muxMp4({
      width: options.width,
      height: options.height,
      videoDescription,
      audioDescription: encodedAudio.description,
      audioSampleRate: mixed.sampleRate,
      audioChannels: mixed.numberOfChannels,
      videoSamples,
      audioSamples,
    })
    options.onProgress(1)
    return { blob, filename }
  }

  const audioPackets: MuxedAudioPacket[] = encodedAudio.samples.map((sample) => ({
    timestampMs: sample.timestampUs / 1000,
    data: sample.data,
  }))
  const blob = muxWebm({
    width: options.width,
    height: options.height,
    durationMs,
    videoCodec: format.videoCodec.startsWith('vp8') ? 'V_VP8' : 'V_VP9',
    audioCodec: 'A_OPUS',
    sampleRate: mixed.sampleRate,
    channels: mixed.numberOfChannels,
    frames: webmFrames,
    audio: audioPackets,
  })
  options.onProgress(1)
  return { blob, filename }
}

export function exportFrameCount(duration: number, frameRate: number): number {
  return Math.max(1, Math.round(Math.max(0, duration) * Math.max(1, frameRate)))
}
