import { useEffect, useRef } from 'react'
import { maxTimelineZoom } from '../lib/layout'
import { projectLength, scrollFromWindow, visibleWindow, windowFromPointer, zoomFromWindow } from '../lib/minimap'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'

function clipColor(clip: TimelineClip): string {
  if (clip.labelColor) return clip.labelColor
  if (clip.kind === 'audio') return '#0f766e'
  if (clip.kind === 'text') return '#b45309'
  if (clip.kind === 'compound') return '#7c3aed'
  if (clip.kind === 'image') return '#4338ca'
  return '#1d4ed8'
}

export function TimelineOverview({
  duration,
  viewportWidth,
  labelWidth,
}: {
  duration: number
  viewportWidth: number
  labelWidth: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const clips = useProjectStore((state) => state.clips)
  const tracks = useProjectStore((state) => state.tracks)
  const markers = useProjectStore((state) => state.markers)
  const playhead = useProjectStore((state) => state.playhead)
  const pxPerSecond = useProjectStore((state) => state.pxPerSecond)
  const scrollLeft = useProjectStore((state) => state.timelineScrollLeft)
  const setTimelineScrollLeft = useProjectStore((state) => state.setTimelineScrollLeft)
  const setPxPerSecond = useProjectStore((state) => state.setPxPerSecond)
  const drag = useRef<{ mode: 'move' | 'start' | 'end'; originX: number; windowStart: number; windowEnd: number } | null>(null)

  const length = projectLength(duration)
  const usable = Math.max(40, viewportWidth - labelWidth)
  const view = visibleWindow(scrollLeft, usable, pxPerSecond, length)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const width = canvas.clientWidth || usable
    const height = canvas.clientHeight || 28
    canvas.width = Math.max(1, Math.round(width * devicePixelRatio))
    canvas.height = Math.max(1, Math.round(height * devicePixelRatio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    ctx.fillStyle = '#161616'
    ctx.fillRect(0, 0, width, height)
    const row = Math.max(3, (height - 4) / Math.max(1, tracks.length))
    tracks.forEach((track, index) => {
      for (const clip of clips.filter((item) => item.trackId === track.id)) {
        const x = (clip.start / length) * width
        const w = Math.max(1, (clip.duration / length) * width)
        ctx.fillStyle = clipColor(clip)
        ctx.fillRect(x, 2 + index * row, w, Math.max(2, row - 1))
      }
    })
    ctx.fillStyle = '#fbbf24'
    for (const marker of markers) {
      ctx.fillRect((marker.time / length) * width, 0, 1, height)
    }
    ctx.fillStyle = '#ff6b4a'
    ctx.fillRect((playhead / length) * width, 0, 1.5, height)
    const x = (view.start / length) * width
    const w = Math.max(8, ((view.end - view.start) / length) * width)
    ctx.strokeStyle = '#8ecbff'
    ctx.lineWidth = 1.5
    ctx.strokeRect(x + 0.5, 0.5, w, height - 1)
  }, [clips, tracks, markers, playhead, length, usable, view.start, view.end])

  const applyWindow = (start: number, end: number, zoom = false) => {
    const next = { start, end }
    if (zoom) setPxPerSecond(zoomFromWindow(next, usable, 8, maxTimelineZoom()))
    const latestZoom = useProjectStore.getState().pxPerSecond
    setTimelineScrollLeft(scrollFromWindow(next, latestZoom))
    const scroller = document.querySelector('[data-testid="timeline-scroll"]')
    if (scroller instanceof HTMLElement) scroller.scrollLeft = scrollFromWindow(next, latestZoom)
  }

  return (
    <div className="timeline-overview" data-testid="timeline-overview">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="slider"
        aria-label="Timeline overview"
        aria-valuemin={0}
        aria-valuemax={length}
        aria-valuenow={view.start}
        onKeyDown={(event) => {
          const span = view.end - view.start
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            applyWindow(Math.max(0, view.start - span * 0.1), Math.max(span, view.end - span * 0.1))
          }
          if (event.key === 'ArrowRight') {
            event.preventDefault()
            applyWindow(Math.min(length - span, view.start + span * 0.1), Math.min(length, view.end + span * 0.1))
          }
        }}
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const x = event.clientX - rect.left
          const startX = (view.start / length) * rect.width
          const endX = (view.end / length) * rect.width
          const mode = Math.abs(x - startX) < 8 ? 'start' : Math.abs(x - endX) < 8 ? 'end' : 'move'
          drag.current = { mode, originX: x, windowStart: view.start, windowEnd: view.end }
          event.currentTarget.setPointerCapture(event.pointerId)
          if (mode === 'move' && (x < startX || x > endX)) {
            const next = windowFromPointer(x, rect.width, length, view.end - view.start)
            applyWindow(next.start, next.end)
          }
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const rect = event.currentTarget.getBoundingClientRect()
          const x = event.clientX - rect.left
          const delta = ((x - drag.current.originX) / Math.max(1, rect.width)) * length
          if (drag.current.mode === 'move') {
            const span = drag.current.windowEnd - drag.current.windowStart
            const start = Math.max(0, Math.min(length - span, drag.current.windowStart + delta))
            applyWindow(start, start + span)
          } else if (drag.current.mode === 'start') {
            applyWindow(Math.max(0, Math.min(drag.current.windowEnd - 0.1, drag.current.windowStart + delta)), drag.current.windowEnd, true)
          } else {
            applyWindow(drag.current.windowStart, Math.min(length, Math.max(drag.current.windowStart + 0.1, drag.current.windowEnd + delta)), true)
          }
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      />
    </div>
  )
}
