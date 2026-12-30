import { pickRecorderMimeType } from './mime'
import { muxVp8Webm, type MuxedFrame } from './webmMuxer'
import { PROJECT_HEIGHT, PROJECT_WIDTH } from '../types'

export function drawDemoFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  time: number,
  width: number,
  height: number,
): void {
  const t = Math.max(0, time)
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, '#141824')
  gradient.addColorStop(0.5, '#1d2436')
  gradient.addColorStop(1, '#2a1b18')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  for (let i = 0; i < 7; i += 1) {
    const x = ((t * 40 + i * 180) % (width + 160)) - 80
    const y = height * 0.28 + Math.sin(t * 1.2 + i) * 46
    ctx.beginPath()
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,107,74,0.22)' : 'rgba(94, 234, 212, 0.16)'
    ctx.arc(x, y, 54 + (i % 3) * 10, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  ctx.fillRect(0, height * 0.72, width, height * 0.28)

  ctx.fillStyle = '#fff4ec'
  ctx.font = `700 ${Math.round(width * 0.07)}px ui-sans-serif, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText('KDCut', width / 2, height * 0.46)

  ctx.fillStyle = '#ffb199'
  ctx.font = `500 ${Math.round(width * 0.028)}px ui-sans-serif, system-ui, sans-serif`
  ctx.fillText('Offline sample project  •  files stay on this device', width / 2, height * 0.54)

  const barWidth = width * 0.42
  const progress = (t % 6) / 6
  ctx.fillStyle = 'rgba(255,255,255,0.12)'
  ctx.fillRect((width - barWidth) / 2, height * 0.62, barWidth, 8)
  ctx.fillStyle = '#ff6b4a'
  ctx.fillRect((width - barWidth) / 2, height * 0.62, barWidth * progress, 8)
}

const SAMPLE_FPS = 30

async function encodeSampleWithWebCodecs(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  durationSec: number,
): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('WebCodecs is not available')
  }

  const config: VideoEncoderConfig = {
    codec: 'vp8',
    width: canvas.width,
    height: canvas.height,
    bitrate: 2_500_000,
    framerate: SAMPLE_FPS,
  }
  const support = await VideoEncoder.isConfigSupported(config)
  if (!support.supported) {
    throw new Error('VP8 encoding is not available')
  }

  const frames: MuxedFrame[] = []
  let encoderError: Error | null = null
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      frames.push({
        timestampMs: chunk.timestamp / 1000,
        keyFrame: chunk.type === 'key',
        data,
      })
    },
    error: (error) => {
      encoderError = error instanceof Error ? error : new Error('Sample encoder failed')
    },
  })
  encoder.configure(config)

  const frameCount = Math.max(1, Math.round(durationSec * SAMPLE_FPS))
  const frameDurationUs = Math.round(1_000_000 / SAMPLE_FPS)
  for (let i = 0; i < frameCount; i += 1) {
    if (encoderError) throw encoderError
    drawDemoFrame(ctx, i / SAMPLE_FPS, canvas.width, canvas.height)
    const frame = new VideoFrame(canvas, {
      timestamp: i * frameDurationUs,
      duration: frameDurationUs,
    })
    try {
      encoder.encode(frame, { keyFrame: i % SAMPLE_FPS === 0 })
    } finally {
      frame.close()
    }
    if (encoder.encodeQueueSize > 8) {
      await new Promise((resolve) => {
        encoder.addEventListener('dequeue', resolve, { once: true })
      })
    }
  }

  await encoder.flush()
  encoder.close()
  if (encoderError) throw encoderError
  if (frames.length === 0) throw new Error('Sample encoder produced no frames')

  frames.sort((a, b) => a.timestampMs - b.timestampMs)
  return muxVp8Webm({
    width: canvas.width,
    height: canvas.height,
    durationMs: durationSec * 1000,
    frames,
  })
}

async function recordSampleWithMediaRecorder(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  durationSec: number,
): Promise<Blob> {
  const mimeType = pickRecorderMimeType()
  if (!mimeType || typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not available')
  }

  const stream = canvas.captureStream(SAMPLE_FPS)
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve()
    recorder.onerror = () => reject(new Error('Sample recorder failed'))
  })

  recorder.start(100)
  const started = performance.now()
  const frameMs = 1000 / SAMPLE_FPS

  await new Promise<void>((resolve) => {
    const tick = () => {
      const time = (performance.now() - started) / 1000
      drawDemoFrame(ctx, time, canvas.width, canvas.height)
      if (time < durationSec) {
        // Timers keep running in a background tab; rAF does not.
        window.setTimeout(tick, frameMs)
      } else {
        resolve()
      }
    }
    tick()
  })

  recorder.stop()
  stream.getTracks().forEach((track) => track.stop())
  await stopped
  return new Blob(chunks, { type: mimeType })
}

async function loadBundledSampleVideo(): Promise<Blob | null> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}sample-demo.webm`)
    if (!response.ok) return null
    const blob = await response.blob()
    return blob.size > 0 ? blob : null
  } catch {
    return null
  }
}

export async function generateSampleVideoBlob(durationSec = 6): Promise<Blob> {
  const bundled = await loadBundledSampleVideo()
  if (bundled) return bundled

  const canvas = document.createElement('canvas')
  canvas.width = PROJECT_WIDTH
  canvas.height = PROJECT_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas is not available')
  }

  try {
    return await encodeSampleWithWebCodecs(ctx, canvas, durationSec)
  } catch {
    return recordSampleWithMediaRecorder(canvas, ctx, durationSec)
  }
}
