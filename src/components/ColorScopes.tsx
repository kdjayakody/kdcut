import { useEffect, useRef } from 'react'
import { computeScopes, histogramPeak } from '../lib/colorScopes'
import { useProjectStore } from '../store/projectStore'

export function ColorScopes({ canvasRef }: { canvasRef: React.RefObject<HTMLCanvasElement | null> }) {
  const playhead = useProjectStore((state) => state.playhead)
  const playing = useProjectStore((state) => state.playing)
  const histRef = useRef<HTMLCanvasElement>(null)
  const waveRef = useRef<HTMLCanvasElement>(null)
  const vectorRef = useRef<HTMLCanvasElement>(null)
  const lastDraw = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const now = performance.now()
    if (playing && now - lastDraw.current < 120) return
    lastDraw.current = now
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const scopes = computeScopes(image)
    drawHistogram(histRef.current, scopes.histogram)
    drawWaveform(waveRef.current, scopes.waveform, scopes.waveformWidth)
    drawVectorscope(vectorRef.current, scopes.vectorscope, scopes.vectorscopeSize)
  }, [canvasRef, playhead, playing])

  return (
    <section className="color-scopes" data-testid="color-scopes" aria-label="Colour scopes">
      <h3>Scopes</h3>
      <canvas ref={histRef} width={256} height={72} data-testid="scope-histogram" aria-label="Histogram" />
      <canvas ref={waveRef} width={256} height={72} data-testid="scope-waveform" aria-label="Luma waveform" />
      <canvas ref={vectorRef} width={128} height={64} data-testid="scope-vectorscope" aria-label="Vectorscope" />
    </section>
  )
}

function drawHistogram(
  canvas: HTMLCanvasElement | null,
  histogram: { r: Uint32Array; g: Uint32Array; b: Uint32Array; y: Uint32Array },
) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const peak = Math.max(1, histogramPeak(histogram.y), histogramPeak(histogram.r), histogramPeak(histogram.g), histogramPeak(histogram.b))
  const plot = (values: Uint32Array, color: string) => {
    ctx.strokeStyle = color
    ctx.beginPath()
    for (let i = 0; i < 256; i += 1) {
      const h = (values[i] / peak) * (canvas.height - 2)
      ctx.moveTo(i, canvas.height)
      ctx.lineTo(i, canvas.height - h)
    }
    ctx.stroke()
  }
  plot(histogram.r, '#f87171')
  plot(histogram.g, '#4ade80')
  plot(histogram.b, '#60a5fa')
  plot(histogram.y, '#f8fafc')
}

function drawWaveform(canvas: HTMLCanvasElement | null, waveform: Float32Array, width: number) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  let peak = 1
  for (const value of waveform) if (value > peak) peak = value
  ctx.fillStyle = '#e2e8f0'
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < 256; y += 1) {
      const count = waveform[x * 256 + y]
      if (!count) continue
      ctx.globalAlpha = Math.min(1, count / peak)
      const px = (x / width) * canvas.width
      const py = canvas.height - (y / 255) * canvas.height
      ctx.fillRect(px, py, Math.max(1, canvas.width / width), 1)
    }
  }
  ctx.globalAlpha = 1
}

function drawVectorscope(canvas: HTMLCanvasElement | null, values: Uint32Array, size: number) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  let peak = 1
  for (const value of values) if (value > peak) peak = value
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const count = values[y * size + x]
      if (!count) continue
      ctx.fillStyle = `rgba(125, 211, 252, ${Math.min(1, count / peak)})`
      ctx.fillRect((x / size) * canvas.width, (y / size) * canvas.height, 2, 2)
    }
  }
}
