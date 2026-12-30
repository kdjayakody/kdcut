export type DecodePath = 'webcodecs' | 'media-element' | 'unsupported'
export type ExportContainer = 'mp4' | 'webm'

export interface CodecProbeResult {
  codec: string
  kind: 'video' | 'audio'
  decode: boolean
  encode: boolean
}

export interface CodecSupportReport {
  webCodecs: boolean
  videoDecoder: boolean
  videoEncoder: boolean
  audioDecoder: boolean
  audioEncoder: boolean
  offscreenCanvas: boolean
  probes: CodecProbeResult[]
}

export interface ExportFormatChoice {
  container: ExportContainer
  mimeType: string
  videoCodec: string
  audioCodec: string
  label: string
  available: boolean
  reason?: string
}

const VIDEO_DECODE_CODECS = [
  'avc1.42E01E',
  'avc1.4D401F',
  'avc1.640028',
  'hev1.1.6.L93.B0',
  'hvc1.1.6.L93.B0',
  'vp8',
  'vp09.00.10.08',
  'av01.0.04M.08',
] as const

const AUDIO_DECODE_CODECS = ['mp4a.40.2', 'opus', 'vorbis', 'mp3', 'flac'] as const

const VIDEO_ENCODE_CODECS = ['avc1.42001f', 'avc1.4d001f', 'vp8', 'vp09.00.10.08', 'av01.0.04M.08'] as const
const AUDIO_ENCODE_CODECS = ['mp4a.40.2', 'opus'] as const

let cached: Promise<CodecSupportReport> | null = null

function hasWebCodecs(): boolean {
  return typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined'
}

async function videoDecodeSupported(codec: string): Promise<boolean> {
  if (typeof VideoDecoder === 'undefined' || typeof VideoDecoder.isConfigSupported !== 'function') return false
  try {
    const result = await VideoDecoder.isConfigSupported({ codec, codedWidth: 1280, codedHeight: 720 })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

async function videoEncodeSupported(codec: string): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') return false
  try {
    const result = await VideoEncoder.isConfigSupported({
      codec,
      width: 1280,
      height: 720,
      bitrate: 2_500_000,
      framerate: 30,
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

async function audioDecodeSupported(codec: string): Promise<boolean> {
  if (typeof AudioDecoder === 'undefined' || typeof AudioDecoder.isConfigSupported !== 'function') return false
  try {
    const result = await AudioDecoder.isConfigSupported({
      codec,
      sampleRate: 48000,
      numberOfChannels: 2,
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

async function audioEncodeSupported(codec: string): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') return false
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

export async function probeCodecSupport(): Promise<CodecSupportReport> {
  if (cached) return cached
  cached = (async () => {
    const probes: CodecProbeResult[] = []
    for (const codec of VIDEO_DECODE_CODECS) {
      probes.push({
        codec,
        kind: 'video',
        decode: await videoDecodeSupported(codec),
        encode: VIDEO_ENCODE_CODECS.includes(codec as (typeof VIDEO_ENCODE_CODECS)[number])
          ? await videoEncodeSupported(codec)
          : false,
      })
    }
    for (const codec of VIDEO_ENCODE_CODECS) {
      if (probes.some((item) => item.codec === codec)) continue
      probes.push({
        codec,
        kind: 'video',
        decode: await videoDecodeSupported(codec),
        encode: await videoEncodeSupported(codec),
      })
    }
    for (const codec of AUDIO_DECODE_CODECS) {
      probes.push({
        codec,
        kind: 'audio',
        decode: await audioDecodeSupported(codec),
        encode: AUDIO_ENCODE_CODECS.includes(codec as (typeof AUDIO_ENCODE_CODECS)[number])
          ? await audioEncodeSupported(codec)
          : false,
      })
    }
    return {
      webCodecs: hasWebCodecs(),
      videoDecoder: typeof VideoDecoder !== 'undefined',
      videoEncoder: typeof VideoEncoder !== 'undefined',
      audioDecoder: typeof AudioDecoder !== 'undefined',
      audioEncoder: typeof AudioEncoder !== 'undefined',
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      probes,
    }
  })()
  return cached
}

export function resetCodecSupportCache(): void {
  cached = null
}

export function codecDisplayName(codec: string): string {
  const value = codec.toLowerCase()
  if (value.startsWith('avc1') || value.startsWith('avc3')) return 'H.264'
  if (value.startsWith('hev1') || value.startsWith('hvc1')) return 'HEVC/H.265'
  if (value.startsWith('vp09') || value === 'vp9') return 'VP9'
  if (value === 'vp8' || value.startsWith('vp08')) return 'VP8'
  if (value.startsWith('av01')) return 'AV1'
  if (value.startsWith('mp4a')) return 'AAC'
  if (value === 'opus') return 'Opus'
  if (value === 'vorbis') return 'Vorbis'
  if (value === 'mp3' || value.startsWith('mp4a.40.34')) return 'MP3'
  if (value === 'flac') return 'FLAC'
  return codec
}

export function unsupportedMediaMessage(fileName: string, codec: string | null, kind: 'video' | 'audio'): string {
  const label = codec ? codecDisplayName(codec) : kind === 'video' ? 'this video codec' : 'this audio codec'
  return `${fileName} uses ${label}, which this browser cannot decode. Try Chrome, Edge, or Firefox, or convert the file to H.264/AAC or VP9/Opus.`
}

export async function decoderSupports(codec: string, kind: 'video' | 'audio'): Promise<boolean> {
  const report = await probeCodecSupport()
  const exact = report.probes.find((item) => item.codec === codec && item.kind === kind)
  if (exact) return exact.decode
  if (kind === 'video') return videoDecodeSupported(codec)
  return audioDecodeSupported(codec)
}

export async function encoderSupports(codec: string, kind: 'video' | 'audio'): Promise<boolean> {
  if (kind === 'video') return videoEncodeSupported(codec)
  return audioEncodeSupported(codec)
}

export function mediaElementCanPlay(mimeType: string): boolean {
  if (typeof document === 'undefined') return false
  const element = document.createElement(mimeType.startsWith('audio/') ? 'audio' : 'video')
  if (typeof element.canPlayType !== 'function') return false
  const result = element.canPlayType(mimeType)
  return result === 'probably' || result === 'maybe'
}

export async function chooseDecodePath(input: {
  kind: 'video' | 'audio' | 'image'
  mimeType: string
  codec?: string | null
}): Promise<DecodePath> {
  if (input.kind === 'image') return 'media-element'
  const report = await probeCodecSupport()
  if (input.codec && report.webCodecs) {
    const supported = await decoderSupports(input.codec, input.kind)
    if (supported) return 'webcodecs'
  }
  if (mediaElementCanPlay(input.mimeType) || !input.codec) return 'media-element'
  if (input.codec) {
    const supported = report.webCodecs ? await decoderSupports(input.codec, input.kind) : false
    if (supported) return 'webcodecs'
    return 'unsupported'
  }
  return 'media-element'
}

export async function listExportFormats(): Promise<ExportFormatChoice[]> {
  const h264 = await encoderSupports('avc1.42001f', 'video') || await encoderSupports('avc1.4d001f', 'video')
  const aac = await encoderSupports('mp4a.40.2', 'audio')
  const vp9 = await encoderSupports('vp09.00.10.08', 'video') || await encoderSupports('vp8', 'video')
  const opus = await encoderSupports('opus', 'audio')
  const recorderWebm = typeof MediaRecorder !== 'undefined' && (
    MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    || MediaRecorder.isTypeSupported('video/webm')
  )

  const mp4Available = h264 && aac
  const webmAvailable = (vp9 && (opus || typeof AudioEncoder === 'undefined')) || recorderWebm || typeof MediaRecorder !== 'undefined'

  return [
    {
      container: 'mp4',
      mimeType: 'video/mp4',
      videoCodec: h264 ? 'avc1.42001f' : '',
      audioCodec: aac ? 'mp4a.40.2' : '',
      label: 'MP4 (H.264/AAC)',
      available: mp4Available,
      reason: mp4Available ? undefined : 'This browser cannot encode H.264 and AAC, so MP4 export is unavailable.',
    },
    {
      container: 'webm',
      mimeType: 'video/webm',
      videoCodec: vp9 ? ((await encoderSupports('vp09.00.10.08', 'video')) ? 'vp09.00.10.08' : 'vp8') : '',
      audioCodec: opus ? 'opus' : '',
      label: 'WebM (VP9/Opus)',
      available: webmAvailable,
      reason: webmAvailable ? undefined : 'This browser cannot encode WebM.',
    },
  ]
}

export async function canUseWebCodecsExport(container: ExportContainer): Promise<boolean> {
  const formats = await listExportFormats()
  const match = formats.find((item) => item.container === container)
  if (!match?.available) return false
  if (typeof VideoEncoder === 'undefined') return false
  if (container === 'mp4') return Boolean(match.videoCodec && match.audioCodec)
  return Boolean(match.videoCodec)
}
