import { useEffect, useRef, useState } from 'react'
import { loadMediaBlob } from '../lib/mediaStore'
import { mixChannelPeaks, slicePeaks } from '../lib/waveform'
import type { MediaAsset, TimelineClip } from '../types'

const peakCache = new Map<string, Float32Array>()
const decodeCache = new Map<string, Promise<AudioBuffer | null>>()

async function decodeAsset(asset: MediaAsset): Promise<AudioBuffer | null> {
  const cached = decodeCache.get(asset.id)
  if (cached) return cached
  const job = (async () => {
    if (typeof AudioContext === 'undefined' && typeof OfflineAudioContext === 'undefined') return null
    try {
      const stored = await loadMediaBlob(asset.id)
      const blob = stored?.blob ?? await fetch(asset.objectUrl).then((response) => response.blob())
      if (!blob) return null
      const ctx = typeof OfflineAudioContext !== 'undefined'
        ? new OfflineAudioContext(1, 1, 44100)
        : new AudioContext()
      const buffer = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
      if ('close' in ctx) void (ctx as AudioContext).close().catch(() => undefined)
      return buffer
    } catch {
      return null
    }
  })()
  decodeCache.set(asset.id, job)
  return job
}

export function ClipWaveform({
  clip,
  asset,
  width,
}: {
  clip: TimelineClip
  asset: MediaAsset | undefined
  width: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [decodedPeaks, setDecodedPeaks] = useState<{ assetId: string; peaks: Float32Array } | null>(null)
  const cachedPeaks = asset ? peakCache.get(asset.id) ?? null : null
  const peaks = cachedPeaks ?? (decodedPeaks && decodedPeaks.assetId === asset?.id ? decodedPeaks.peaks : null)

  useEffect(() => {
    if (!asset || (asset.kind !== 'audio' && asset.kind !== 'video')) return
    if (peakCache.has(asset.id)) return
    let cancelled = false
    void decodeAsset(asset).then((buffer) => {
      if (!buffer || cancelled) return
      const next = mixChannelPeaks(buffer, 512)
      peakCache.set(asset.id, next)
      setDecodedPeaks({ assetId: asset.id, peaks: next })
    })
    return () => {
      cancelled = true
    }
  }, [asset])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !peaks || !asset) return
    const cssWidth = Math.max(1, Math.floor(width))
    const cssHeight = 44
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    canvas.width = Math.floor(cssWidth * dpr)
    canvas.height = Math.floor(cssHeight * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssWidth, cssHeight)
    const visible = slicePeaks(peaks, clip.trimIn, clip.trimOut, Math.max(asset.duration, clip.trimOut, 0.001))
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    const mid = cssHeight / 2
    for (let x = 0; x < cssWidth; x += 1) {
      const index = Math.min(visible.length - 1, Math.floor((x / cssWidth) * visible.length))
      const amp = Math.max(1, (visible[index] ?? 0) * (cssHeight * 0.42))
      ctx.fillRect(x, mid - amp, 1, amp * 2)
    }
  }, [asset, clip.trimIn, clip.trimOut, peaks, width])

  if (!asset || (clip.kind !== 'audio' && clip.kind !== 'video')) return null
  return <canvas ref={canvasRef} className="clip-waveform" aria-hidden="true" data-testid="clip-waveform" />
}
