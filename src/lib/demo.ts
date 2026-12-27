import { pickRecorderMimeType } from './mime'
import { PROJECT_HEIGHT, PROJECT_WIDTH } from '../types'

export function drawDemoFrame(
  ctx: CanvasRenderingContext2D,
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

export async function generateSampleVideoBlob(durationSec = 6): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = PROJECT_WIDTH
  canvas.height = PROJECT_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas is not available')
  }

  const mimeType = pickRecorderMimeType()
  if (!mimeType || typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not available')
  }

  const stream = canvas.captureStream(30)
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

  await new Promise<void>((resolve) => {
    const tick = (now: number) => {
      const time = (now - started) / 1000
      drawDemoFrame(ctx, time, canvas.width, canvas.height)
      if (time < durationSec) {
        requestAnimationFrame(tick)
      } else {
        resolve()
      }
    }
    requestAnimationFrame(tick)
  })

  recorder.stop()
  stream.getTracks().forEach((track) => track.stop())
  await stopped
  return new Blob(chunks, { type: mimeType })
}
