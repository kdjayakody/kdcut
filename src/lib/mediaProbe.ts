import { demuxMedia } from './demux/demuxMedia'

export interface ProbedMedia {
  videoCodec?: string
  audioCodec?: string
  sampleRate?: number
  channelCount?: number
  frameRate?: number
  frameRateApprox?: boolean
}

function friendlyCodec(codec: string | undefined): string | undefined {
  if (!codec) return undefined
  const name = codec.toLowerCase()
  if (name.startsWith('avc1') || name.startsWith('avc3')) return 'H.264'
  if (name.startsWith('hvc1') || name.startsWith('hev1')) return 'H.265'
  if (name.startsWith('vp09') || name.startsWith('vp9')) return 'VP9'
  if (name.startsWith('vp08') || name.startsWith('vp8')) return 'VP8'
  if (name.startsWith('av01')) return 'AV1'
  if (name.startsWith('mp4a')) return 'AAC'
  if (name.includes('opus')) return 'Opus'
  if (name.includes('vorbis')) return 'Vorbis'
  if (name.includes('mp3')) return 'MP3'
  if (name.includes('flac')) return 'FLAC'
  if (name.includes('pcm')) return 'PCM'
  return codec
}

function frameRateFromSamples(samples: Array<{ timestampUs: number; durationUs: number }>): number | undefined {
  if (samples.length < 2) return undefined
  const durations = samples
    .map((sample) => sample.durationUs)
    .filter((value) => value > 0)
    .slice(0, 48)
  if (durations.length === 0) {
    const span = samples[Math.min(samples.length - 1, 24)].timestampUs - samples[0].timestampUs
    const frames = Math.min(samples.length - 1, 24)
    if (span <= 0 || frames <= 0) return undefined
    return Math.round((frames * 1_000_000) / span * 1000) / 1000
  }
  const avg = durations.reduce((sum, value) => sum + value, 0) / durations.length
  if (avg <= 0) return undefined
  return Math.round((1_000_000 / avg) * 1000) / 1000
}

export async function probeMediaBlob(blob: Blob, mimeType: string): Promise<ProbedMedia> {
  const result: ProbedMedia = {}
  try {
    const demuxed = demuxMedia(await blob.arrayBuffer(), mimeType)
    if (demuxed.video) {
      result.videoCodec = friendlyCodec(demuxed.video.codec)
      const fps = frameRateFromSamples(demuxed.video.samples)
      if (fps) {
        result.frameRate = fps
        result.frameRateApprox = false
      }
    }
    if (demuxed.audio) {
      result.audioCodec = friendlyCodec(demuxed.audio.codec)
      result.sampleRate = demuxed.audio.sampleRate
      result.channelCount = demuxed.audio.numberOfChannels
    }
  } catch {
    // Fall through to Web Audio for containers the demuxer does not read.
  }

  if ((result.sampleRate === undefined || result.channelCount === undefined) && typeof AudioContext !== 'undefined') {
    const ctx = new AudioContext()
    try {
      const buffer = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
      result.sampleRate ??= buffer.sampleRate
      result.channelCount ??= buffer.numberOfChannels
      if (!result.audioCodec && (mimeType.includes('wav') || mimeType.includes('wave'))) result.audioCodec = 'PCM'
    } catch {
      // Leave unknown fields empty.
    } finally {
      void ctx.close().catch(() => undefined)
    }
  }

  if (mimeType.includes('wav') || mimeType.includes('wave')) {
    const wav = readWavFormat(new Uint8Array(await blob.slice(0, 64).arrayBuffer()))
    if (wav) {
      result.sampleRate = wav.sampleRate
      result.channelCount = wav.channels
      result.audioCodec = 'PCM'
    }
  }

  return result
}

function readWavFormat(bytes: Uint8Array): { sampleRate: number; channels: number } | null {
  if (bytes.length < 36) return null
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11])
  if (riff !== 'RIFF' || wave !== 'WAVE') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { channels: view.getUint16(22, true), sampleRate: view.getUint32(24, true) }
}

export async function estimateVideoFrameRate(url: string): Promise<number | undefined> {
  if (typeof document === 'undefined') return undefined
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = () => reject(new Error('frame'))
    })
    if (typeof video.requestVideoFrameCallback !== 'function') return undefined
    const times: number[] = []
    await new Promise<void>((resolve) => {
      const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
        times.push(meta.mediaTime)
        if (times.length >= 8) {
          resolve()
          return
        }
        video.requestVideoFrameCallback(onFrame)
      }
      video.requestVideoFrameCallback(onFrame)
      void video.play().catch(() => resolve())
      window.setTimeout(() => resolve(), 1500)
    })
    video.pause()
    if (times.length < 3) return undefined
    const deltas = []
    for (let i = 1; i < times.length; i += 1) {
      const delta = times[i] - times[i - 1]
      if (delta > 0.001) deltas.push(delta)
    }
    if (deltas.length === 0) return undefined
    const avg = deltas.reduce((sum, value) => sum + value, 0) / deltas.length
    return Math.round((1 / avg) * 100) / 100
  } catch {
    return undefined
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
