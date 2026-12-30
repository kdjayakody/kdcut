import { formatTick, rulerStepForZoom, rulerTicks } from '../lib/ruler'
import { clampFades, supportsVisualFade } from '../lib/fade'
import { markerLeftPx, maxTimelineZoom, pinchZoom, sliderToZoom, timelineWheelScrollDelta, trackLabelText, trackLabelWidth, zoomScrollLeft, zoomToSlider } from '../lib/layout'
import { clamp } from '../lib/time'
import { useLayoutMode } from '../lib/useLayoutMode'
import {
  useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type Ref,
} from 'react'
import { clipLabelName, CLIP_LABELS, labelTextColor } from '../lib/labels'
import { createId } from '../lib/ids'
import { saveMediaBlob } from '../lib/idb'
import { mediaRuntime } from '../engine/runtime'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip, TrackKind } from '../types'
import { Icon, type IconName } from './Icon'
import { Range } from './Range'
import { ClipContextMenu } from './ClipContextMenu'
import { ClipWaveform } from './ClipWaveform'
import { ClipFilmstrip } from './ClipFilmstrip'
import { clipDisplayName, nextTrackHeight, trackRowHeight } from '../lib/clipDisplay'
import { loadAudioScrubEnabled, playScrubGrain, saveAudioScrubEnabled } from '../lib/audioScrub'

const TRACK_ICONS: Record<TrackKind, IconName> = { video: 'video', text: 'text', audio: 'audio' }

function clipColor(clip: TimelineClip): string {
  if (clip.labelColor) return clip.labelColor
  if (clip.kind === 'audio') return '#0f766e'
  if (clip.kind === 'text') return '#b45309'
  if (clip.kind === 'image') return '#4338ca'
  return '#1d4ed8'
}

export interface TimelineHandle {
  zoomAtPlayhead: (steps: number) => void
}


async function captureFreezeFrame(): Promise<Blob | null> {
  const state = useProjectStore.getState()
  const canvas = document.createElement('canvas')
  canvas.width = state.width
  canvas.height = state.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  mediaRuntime.sync(state.clips, state.assets, state.playhead, false, state.volume, state.muted, 1, state.tracks)
  await mediaRuntime.waitForFrame(state.clips, state.assets, state.playhead)
  const latest = useProjectStore.getState()
  mediaRuntime.sync(latest.clips, latest.assets, latest.playhead, false, latest.volume, latest.muted, 1, latest.tracks)
  mediaRuntime.draw(ctx, latest.clips, latest.assets, latest.playhead, latest.width, latest.height, latest.tracks)
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
}

export function Timeline({ onShowShortcuts, ref }: { onShowShortcuts: () => void; ref?: Ref<TimelineHandle> }) {
  const tracks = useProjectStore((state) => state.tracks)
  const clips = useProjectStore((state) => state.clips)
  const assets = useProjectStore((state) => state.assets)
  const markers = useProjectStore((state) => state.markers)
  const playhead = useProjectStore((state) => state.playhead)
  const pxPerSecond = useProjectStore((state) => state.pxPerSecond)
  const setPxPerSecond = useProjectStore((state) => state.setPxPerSecond)
  const zoomMode = useProjectStore((state) => state.zoomMode)
  const setZoomMode = useProjectStore((state) => state.setZoomMode)
  const timelineScrollLeft = useProjectStore((state) => state.timelineScrollLeft)
  const setTimelineScrollLeft = useProjectStore((state) => state.setTimelineScrollLeft)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const selectedClipIds = useProjectStore((state) => state.selectedClipIds)
  const selectClip = useProjectStore((state) => state.selectClip)
  const selectClips = useProjectStore((state) => state.selectClips)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const selectMarker = useProjectStore((state) => state.selectMarker)
  const addMarker = useProjectStore((state) => state.addMarker)
  const moveMarker = useProjectStore((state) => state.moveMarker)
  const setPlayhead = useProjectStore((state) => state.setPlayhead)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const moveClip = useProjectStore((state) => state.moveClip)
  const moveClips = useProjectStore((state) => state.moveClips)
  const trimClip = useProjectStore((state) => state.trimClip)
  const setClipFade = useProjectStore((state) => state.setClipFade)
  const persist = useProjectStore((state) => state.persist)
  const toggleTrackMute = useProjectStore((state) => state.toggleTrackMute)
  const toggleTrackSolo = useProjectStore((state) => state.toggleTrackSolo)
  const toggleTrackLock = useProjectStore((state) => state.toggleTrackLock)
  const toggleTrackHide = useProjectStore((state) => state.toggleTrackHide)
  const addTrack = useProjectStore((state) => state.addTrack)
  const removeTrack = useProjectStore((state) => state.removeTrack)
  const reorderTracks = useProjectStore((state) => state.reorderTracks)
  const selectTrack = useProjectStore((state) => state.selectTrack)
  const selectedTrackId = useProjectStore((state) => state.selectedTrackId)
  const ripple = useProjectStore((state) => state.ripple)
  const setRipple = useProjectStore((state) => state.setRipple)
  const tool = useProjectStore((state) => state.tool)
  const setTool = useProjectStore((state) => state.setTool)
  const markIn = useProjectStore((state) => state.markIn)
  const markOut = useProjectStore((state) => state.markOut)
  const clearInOut = useProjectStore((state) => state.clearInOut)
  const inPoint = useProjectStore((state) => state.inPoint)
  const outPoint = useProjectStore((state) => state.outPoint)
  const closeGap = useProjectStore((state) => state.closeGap)
  const splitClipAt = useProjectStore((state) => state.splitClipAt)
  const slipClip = useProjectStore((state) => state.slipClip)
  const slideClip = useProjectStore((state) => state.slideClip)
  const rollTrim = useProjectStore((state) => state.rollTrim)
  const copySelected = useProjectStore((state) => state.copySelected)
  const duplicateSelected = useProjectStore((state) => state.duplicateSelected)
  const detachAudio = useProjectStore((state) => state.detachAudio)
  const restoreAudio = useProjectStore((state) => state.restoreAudio)
  const linkSelected = useProjectStore((state) => state.linkSelected)
  const unlinkSelected = useProjectStore((state) => state.unlinkSelected)
  const copyAttributes = useProjectStore((state) => state.copyAttributes)
  const pasteAttributes = useProjectStore((state) => state.pasteAttributes)
  const reverseSelected = useProjectStore((state) => state.reverseSelected)
  const freezeFrame = useProjectStore((state) => state.freezeFrame)
  const splitSelected = useProjectStore((state) => state.splitSelected)
  const splitAllAtPlayhead = useProjectStore((state) => state.splitAllAtPlayhead)
  const snapping = useProjectStore((state) => state.snapping)
  const setSnapping = useProjectStore((state) => state.setSnapping)
  const snapGuide = useProjectStore((state) => state.snapGuide)
  const labelFilter = useProjectStore((state) => state.labelFilter)
  const setLabelFilter = useProjectStore((state) => state.setLabelFilter)
  const labelNames = useProjectStore((state) => state.labelNames)
  const setTrackColor = useProjectStore((state) => state.setTrackColor)
  const setTrackHeight = useProjectStore((state) => state.setTrackHeight)
  const toggleTrackCollapsed = useProjectStore((state) => state.toggleTrackCollapsed)
  const toggleClipDisabled = useProjectStore((state) => state.toggleClipDisabled)
  const selectClipsByLabel = useProjectStore((state) => state.selectClipsByLabel)
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const addTextOverlay = useProjectStore((state) => state.addTextOverlay)
  const timelineRef = useRef<HTMLElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const canUndo = useProjectStore((state) => state.past.length > 0)
  const canRedo = useProjectStore((state) => state.future.length > 0)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const commitHistorySnapshot = useProjectStore((state) => state.commitHistorySnapshot)
  const layoutMode = useLayoutMode()
  const labelWidth = trackLabelWidth(layoutMode)

  const totalDuration = useMemo(() => {
    const clipEnd = clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0)
    const markerEnd = markers.reduce((max, marker) => Math.max(max, marker.time), 0)
    return Math.max(clipEnd, markerEnd, 1)
  }, [clips, markers])
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const marqueeRef = useRef<{
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const dragRef = useRef<{
    clipId: string
    mode: 'move' | 'start' | 'end' | 'fade-in' | 'fade-out' | 'slip' | 'slide' | 'roll'
    originX: number
    originStart: number
    originEnd: number
    originFadeIn: number
    originFadeOut: number
    originTrimIn: number
    groupOrigins: Array<{ id: string; start: number }>
    beforeClips: TimelineClip[]
  } | null>(null)
  const [markerPreview, setMarkerPreview] = useState<{ id: string; time: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; clipId: string | null; trackId: string; time: number; openedAt?: number } | null>(null)
  const [bladeX, setBladeX] = useState<number | null>(null)
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null)
  const cancelLongPress = () => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current.timer)
      longPressRef.current = null
    }
  }
  const startLongPress = (
    event: React.PointerEvent,
    open: (x: number, y: number) => void,
  ) => {
    if (event.pointerType !== 'touch') return
    cancelLongPress()
    const x = event.clientX
    const y = event.clientY
    longPressRef.current = {
      x,
      y,
      timer: window.setTimeout(() => {
        longPressRef.current = null
        dragRef.current = null
        open(x, y)
      }, 500),
    }
  }
  const moveLongPress = (event: React.PointerEvent) => {
    const press = longPressRef.current
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancelLongPress()
  }
  const moveTrack = (trackId: string, direction: -1 | 1) => {
    const ids = tracks.map((track) => track.id)
    const index = ids.indexOf(trackId)
    const target = index + direction
    if (index < 0 || target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorderTracks(ids)
  }
  const markerDragRef = useRef<{
    markerId: string
    originX: number
    originTime: number
    moved: boolean
  } | null>(null)

  // Finish a marquee drag even when the pointer is released outside the timeline.
  useEffect(() => {
    const endMarquee = () => {
      if (!marqueeRef.current) return
      marqueeRef.current = null
      setMarquee(null)
    }
    window.addEventListener('pointerup', endMarquee)
    window.addEventListener('pointercancel', endMarquee)
    return () => {
      window.removeEventListener('pointerup', endMarquee)
      window.removeEventListener('pointercancel', endMarquee)
    }
  }, [])

  const minimumZoom = Math.min(20, 200 / totalDuration, pxPerSecond)
  const pendingScroll = useRef<number | null>(null)
  const setManualZoom = useCallback((value: number, minimum: number) => {
    setZoomMode('manual')
    setPxPerSecond(value, minimum)
  }, [setPxPerSecond, setZoomMode])
  const zoomBy = useCallback((steps: number, clientX?: number) => {
    const el = scrollRef.current
    if (!el) return
    const { pxPerSecond: zoom, playhead } = useProjectStore.getState()
    const next = clamp(zoom * 1.25 ** steps, minimumZoom, maxTimelineZoom())
    setZoomMode('manual')
    if (next === zoom) return

    // Sticky labels and empty space past the project have no time under the pointer.
    let anchor = playhead
    if (clientX !== undefined) {
      const x = clientX - el.getBoundingClientRect().left - labelWidth
      const time = (el.scrollLeft + x) / zoom
      if (x >= 0 && time <= totalDuration) anchor = time
    }
    pendingScroll.current = zoomScrollLeft(anchor, zoom, next, el.scrollLeft, el.clientWidth - labelWidth)
    setPxPerSecond(next, minimumZoom)
  }, [labelWidth, minimumZoom, setPxPerSecond, setZoomMode, totalDuration])

  useImperativeHandle(ref, () => ({ zoomAtPlayhead: zoomBy }), [zoomBy])

  useLayoutEffect(() => {
    const left = pendingScroll.current
    pendingScroll.current = null
    const inner = innerRef.current
    const el = scrollRef.current
    if (!inner || !el) return
    // Even short projects need enough trailing space to hold the anchor after layout.
    inner.style.minWidth = left ? `calc(100% + ${Math.ceil(left)}px)` : ''
    if (left !== null) el.scrollLeft = left
  }, [labelWidth, pxPerSecond, totalDuration])

  useEffect(() => {
    const el = timelineRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        if (!event.deltaY) return
        event.preventDefault()
        // Scale small trackpad deltas smoothly, up to one toolbar step per tick.
        const steps = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
          ? clamp(-event.deltaY / 100, -1, 1)
          : -Math.sign(event.deltaY)
        zoomBy(steps, event.clientX)
        return
      }
      const scrollEl = scrollRef.current
      if (!scrollEl || !scrollEl.contains(event.target as Node)) return
      const horizontalDelta = timelineWheelScrollDelta({
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        scrollHeight: scrollEl.scrollHeight,
        clientHeight: scrollEl.clientHeight,
        scrollWidth: scrollEl.scrollWidth,
        clientWidth: scrollEl.clientWidth,
      })
      if (horizontalDelta === null) return
      event.preventDefault()
      scrollEl.scrollLeft += horizontalDelta
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  const tickStep = rulerStepForZoom(pxPerSecond)
  const finishDrag = () => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    const afterClips = useProjectStore.getState().clips
    const changed = drag.beforeClips.some((before) => {
      const after = afterClips.find((item) => item.id === before.id)
      return (
        !after ||
        before.start !== after.start ||
        before.trimIn !== after.trimIn ||
        before.trimOut !== after.trimOut ||
        (before.fadeIn ?? 0) !== (after.fadeIn ?? 0) ||
        (before.fadeOut ?? 0) !== (after.fadeOut ?? 0)
      )
    })
    if (!changed) return
    commitHistorySnapshot(drag.beforeClips)
    persist()
    if (drag.mode === 'start' || drag.mode === 'end') {
      const clip = afterClips.find((item) => item.id === drag.clipId)
      if (clip && !useProjectStore.getState().busyLabel && useProjectStore.getState().exportProgress === null) {
        useProjectStore.getState().setStatusMessage(`Trimmed clip to ${clip.duration.toFixed(2)} s`)
      }
    }
    useProjectStore.getState().setSnapGuide(null)
  }

  const ticks = useMemo(() => rulerTicks(totalDuration, tickStep), [totalDuration, tickStep])
  // Reach past the last ruler tick so lanes never end before the ruler does.
  const lastTick = ticks[ticks.length - 1]
  const laneWidth = Math.max(totalDuration * pxPerSecond + 240, lastTick * pxPerSecond + 40, 800)

  const fitToScreen = useCallback(() => {
    setZoomMode('fit')
    const containerWidth = scrollRef.current?.clientWidth ?? 800
    const available = Math.max(200, containerWidth - labelWidth - 32)
    if (innerRef.current) innerRef.current.style.minWidth = ''
    setPxPerSecond(available / totalDuration, minimumZoom)
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0
    }
  }, [labelWidth, minimumZoom, setPxPerSecond, setZoomMode, totalDuration])

  const hasClips = clips.length > 0
  useEffect(() => {
    // The initial phone layout fits automatically. Thereafter only an adaptive
    // fit (including the Fit button) tracks viewport changes; explicit zoom wins.
    const refit = () => {
      if (!hasClips || zoomMode === 'manual') return
      if (zoomMode === 'fit' || layoutMode === 'phone') fitToScreen()
    }
    refit()
    window.addEventListener('resize', refit)
    return () => window.removeEventListener('resize', refit)
  }, [fitToScreen, hasClips, layoutMode, zoomMode])

  const restoredScroll = useRef(false)
  const scrollSaveTimer = useRef(0)
  useLayoutEffect(() => {
    if (restoredScroll.current) return
    const el = scrollRef.current
    if (!el) return
    restoredScroll.current = true
    if (timelineScrollLeft > 0) el.scrollLeft = timelineScrollLeft
  }, [timelineScrollLeft])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const touchDistance = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return
      pinchRef.current = {
        distance: touchDistance(event.touches),
        zoom: useProjectStore.getState().pxPerSecond,
      }
    }

    const onTouchMove = (event: TouchEvent) => {
      const pinch = pinchRef.current
      if (!pinch || event.touches.length !== 2) return
      event.preventDefault()
      const duration = Math.max(
        useProjectStore.getState().clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0),
        1,
      )
      const currentZoom = useProjectStore.getState().pxPerSecond
      const minZoom = Math.min(20, 200 / duration, currentZoom)
      setManualZoom(pinchZoom(pinch.distance, touchDistance(event.touches), pinch.zoom, minZoom, maxTimelineZoom()), minZoom)
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinchRef.current = null
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [setManualZoom])

  const timeFromEvent = (event: { clientX: number }, lane: HTMLElement) => {
    const rect = lane.getBoundingClientRect()
    return Math.max(0, (event.clientX - rect.left) / pxPerSecond)
  }

  return (
    <section ref={timelineRef} className="timeline" style={{ ['--track-label-width' as string]: `${labelWidth}px` }}>
      <div className="timeline-toolbar" role="toolbar" aria-label="Timeline tools">
        <button
          type="button"
          className="btn btn-quiet btn-icon"
          data-testid="undo-button"
          onClick={undo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl/Cmd+Z)"
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-icon"
          data-testid="redo-button"
          onClick={redo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl/Cmd+Shift+Z)"
        >
          <Icon name="redo" />
        </button>
        <span className="toolbar-divider" />
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="split-clip"
          disabled={!selectedClipId}
          onClick={splitSelected}
          aria-label="Split at playhead"
          title="Split the selected clip at the playhead (S)"
        >
          <Icon name="split" />
          <span className="btn-label">Split</span>
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="split-all"
          onClick={splitAllAtPlayhead}
          aria-label="Split all at playhead"
          title="Split all tracks at the playhead (Shift+S)"
        >
          <Icon name="split" />
          <span className="btn-label">Split all</span>
        </button>
        <button
          type="button"
          className={`btn btn-quiet ${snapping ? 'btn-primary' : ''}`}
          data-testid="snap-toggle"
          aria-pressed={snapping}
          aria-label="Snap clips"
          title="Snap clips and the playhead (N)"
          onClick={() => setSnapping(!snapping)}
        >
          Snap
        </button>
        <label className="label-filter">
          <span className="sr-only">Filter clips by colour label</span>
          <select
            data-testid="label-filter"
            aria-label="Filter clips by colour label"
            value={labelFilter[0] ?? ''}
            onChange={(event) => setLabelFilter(event.target.value ? [event.target.value] : [])}
          >
            <option value="">All labels</option>
            <option value="unlabelled">Unlabelled</option>
            {CLIP_LABELS.map((label) => (
              <option key={label.id} value={label.hex}>{clipLabelName(label.hex, labelNames)}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="delete-clip"
          disabled={selectedClipIds.length === 0 && !selectedClipId}
          onClick={deleteSelected}
          aria-label="Delete"
          title="Delete selected clips (Delete)"
        >
          <Icon name="trash" />
          <span className="btn-label">Delete</span>
        </button>
        <span className="toolbar-divider" />
        <button type="button" className={`btn btn-quiet ${tool === 'blade' ? 'btn-primary' : ''}`} data-testid="blade-tool" aria-pressed={tool === 'blade'} aria-label="Blade" onClick={() => setTool(tool === 'blade' ? 'select' : 'blade')} title="Blade tool (B)"><Icon name="blade" /><span className="btn-label">Blade</span></button>
        <button type="button" className={`btn btn-quiet ${tool === 'slip' ? 'btn-primary' : ''}`} data-testid="slip-tool" aria-pressed={tool === 'slip'} aria-label="Slip" onClick={() => setTool(tool === 'slip' ? 'select' : 'slip')} title="Slip"><Icon name="slip" /><span className="btn-label">Slip</span></button>
        <button type="button" className={`btn btn-quiet ${tool === 'slide' ? 'btn-primary' : ''}`} data-testid="slide-tool" aria-pressed={tool === 'slide'} aria-label="Slide" onClick={() => setTool(tool === 'slide' ? 'select' : 'slide')} title="Slide"><Icon name="slide" /><span className="btn-label">Slide</span></button>
        <button type="button" className={`btn btn-quiet ${tool === 'roll' ? 'btn-primary' : ''}`} data-testid="roll-tool" aria-pressed={tool === 'roll'} aria-label="Roll" onClick={() => setTool(tool === 'roll' ? 'select' : 'roll')} title="Roll"><Icon name="roll" /><span className="btn-label">Roll</span></button>
        <button type="button" className={`btn btn-quiet ${ripple ? 'btn-primary' : ''}`} data-testid="ripple-toggle" aria-pressed={ripple} aria-label="Ripple editing" onClick={() => setRipple(!ripple)} title="Ripple editing"><Icon name="ripple" /><span className="btn-label">Ripple</span></button>
        <button type="button" className="btn btn-quiet" data-testid="mark-in" aria-label="Mark in" onClick={markIn} title="Mark in (I)"><Icon name="markIn" /><span className="btn-label">In</span></button>
        <button type="button" className="btn btn-quiet" data-testid="mark-out" aria-label="Mark out" onClick={markOut} title="Mark out (O)"><Icon name="markOut" /><span className="btn-label">Out</span></button>
        <button type="button" className="btn btn-quiet" data-testid="clear-inout" aria-label="Clear in and out" onClick={clearInOut} title="Clear in/out"><Icon name="close" /><span className="btn-label">Clear</span></button>
        <button type="button" className="btn btn-quiet" data-testid="add-video-track" aria-label="Add video track" onClick={() => addTrack('video')} title="Add video track"><Icon name="video" /><span className="btn-label">+V</span></button>
        <button type="button" className="btn btn-quiet" data-testid="add-audio-track" aria-label="Add audio track" onClick={() => addTrack('audio')} title="Add audio track"><Icon name="audio" /><span className="btn-label">+A</span></button>
        <button type="button" className="btn btn-quiet" data-testid="add-text-track" aria-label="Add text track" onClick={() => addTrack('text')} title="Add text track"><Icon name="text" /><span className="btn-label">+T</span></button>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="freeze-frame"
          aria-label="Freeze frame"
          title="Freeze frame at playhead"
          onClick={() => {
            void captureFreezeFrame().then((blob) => {
              if (!blob) return
              const id = createId('asset')
              void saveMediaBlob({ id, blob, name: 'Freeze frame', mimeType: 'image/png' }).then(() => {
                freezeFrame({
                  asset: {
                    id,
                    name: 'Freeze frame',
                    kind: 'image',
                    mimeType: 'image/png',
                    duration: 2,
                    objectUrl: URL.createObjectURL(blob),
                    size: blob.size,
                  },
                })
              })
            })
          }}
        >
          <Icon name="freeze" />
          <span className="btn-label">Freeze</span>
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="add-text"
          onClick={addTextOverlay}
          aria-label="Add text"
          title="Add text at the playhead"
        >
          <Icon name="text" />
          <span className="btn-label">Text</span>
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="add-marker"
          onClick={() => addMarker()}
          aria-label="Add marker"
          title="Add marker at playhead (M)"
        >
          <Icon name="marker" />
          <span className="btn-label">Marker</span>
        </button>
          <label className="field-inline" htmlFor="audio-scrub">
            <input
              id="audio-scrub"
              name="audio-scrub"
              data-testid="audio-scrub"
              type="checkbox"
              defaultChecked={loadAudioScrubEnabled()}
              onChange={(event) => saveAudioScrubEnabled(event.target.checked)}
            />
            Audio scrub
          </label>
          <span className="toolbar-spacer" />
        <button
          type="button"
          className="btn btn-quiet btn-icon zoom-step"
          disabled={pxPerSecond <= minimumZoom}
          data-testid="zoom-out"
          onClick={() => setManualZoom(pxPerSecond / 1.25, minimumZoom)}
          aria-label="Zoom timeline out"
          title="Zoom out"
        >
          <Icon name="minus" />
        </button>
        <Range
          id="timeline-zoom"
          name="timeline-zoom"
          className="zoom-range"
          min={0}
          max={1}
          step="any"
          value={zoomToSlider(pxPerSecond, minimumZoom, maxTimelineZoom())}
          onChange={(event) => setManualZoom(sliderToZoom(Number(event.target.value), minimumZoom, maxTimelineZoom()), minimumZoom)}
          aria-label="Timeline zoom"
          data-testid="timeline-zoom"
        />
        <button
          type="button"
          className="btn btn-quiet btn-icon zoom-step"
          disabled={pxPerSecond >= maxTimelineZoom()}
          data-testid="zoom-in"
          onClick={() => setManualZoom(pxPerSecond * 1.25, minimumZoom)}
          aria-label="Zoom timeline in"
          title="Zoom in"
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="btn btn-quiet zoom-fit"
          data-testid="zoom-fit"
          aria-pressed={zoomMode === 'fit'}
          onClick={fitToScreen}
          aria-label="Fit timeline"
          title="Fit the whole timeline"
        >
          <Icon name="fit" />
          <span className="btn-label">Fit</span>
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-icon shortcuts-button"
          onClick={onShowShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <Icon name="help" />
        </button>
      </div>
      <div
        className="timeline-scroll"
        onPointerMove={(event) => {
          if (tool !== 'blade') {
            if (bladeX != null) setBladeX(null)
            return
          }
          setBladeX(event.clientX)
        }}
        ref={scrollRef}
        tabIndex={-1}
        data-testid="timeline-scroll"
        onScroll={({ currentTarget }) => {
          currentTarget.style.setProperty('--timeline-scroll-left', `${currentTarget.scrollLeft}px`)
          window.clearTimeout(scrollSaveTimer.current)
          const left = currentTarget.scrollLeft
          scrollSaveTimer.current = window.setTimeout(() => setTimelineScrollLeft(left), 200)
        }}
      >
        <div
          className="timeline-inner"
          ref={innerRef}
          style={{ width: laneWidth + labelWidth }}
          onPointerMove={(event) => {
            const box = marqueeRef.current
            const inner = innerRef.current
            if (!box || !inner) return
            const rect = inner.getBoundingClientRect()
            const curX = event.clientX - rect.left
            const curY = event.clientY - rect.top
            if (Math.hypot(curX - box.originX, curY - box.originY) > 4) {
              box.moved = true
            }
            if (!box.moved) return
            const x = Math.min(box.originX, curX)
            const y = Math.min(box.originY, curY)
            const w = Math.abs(curX - box.originX)
            const h = Math.abs(curY - box.originY)
            setMarquee({ x, y, w, h })
            const selStart = Math.max(0, (x - labelWidth) / pxPerSecond)
            const selEnd = Math.max(0, (x + w - labelWidth) / pxPerSecond)
            const matching: string[] = []
            let trackTop = 28
            tracks.forEach((track) => {
              const height = trackRowHeight(track)
              const trackBottom = trackTop + height
              if (!(y + h < trackTop || y > trackBottom)) {
                for (const clip of clips) {
                  if (clip.trackId !== track.id) continue
                  if (clip.start + clip.duration >= selStart && clip.start <= selEnd) {
                    matching.push(clip.id)
                  }
                }
              }
              trackTop = trackBottom
            })
            selectClips(matching)
          }}
          onPointerUp={() => {
            const selecting = Boolean(marqueeRef.current?.moved)
            marqueeRef.current = null
            setMarquee(null)
            if (selecting && !useProjectStore.getState().busyLabel && useProjectStore.getState().exportProgress === null) {
              const count = useProjectStore.getState().selectedClipIds.length
              useProjectStore.getState().setStatusMessage(count > 0 ? `Selected ${count} clip${count === 1 ? '' : 's'}` : 'Selection cleared')
            }
          }}
          onPointerCancel={() => {
            marqueeRef.current = null
            setMarquee(null)
          }}
        >
          {marquee ? (
            <div
              className="marquee-box"
              data-testid="marquee-box"
              style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
            />
          ) : null}
          <div
            className="playhead"
            style={{ left: labelWidth + playhead * pxPerSecond }}
            data-testid="playhead"
          />
          <div className="ruler-corner" />
          <div
            className="ruler"
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('.timeline-marker')) return
              const lane = event.currentTarget
              const rect = lane.getBoundingClientRect()
              selectMarker(null)
              setPlaying(false)
              const time = (event.clientX - rect.left - labelWidth) / pxPerSecond
              setPlayhead(time)
              void playScrubGrain(time, clips, assets)
            }}
            onPointerMove={(event) => {
              if (event.buttons !== 1) return
              if ((event.target as HTMLElement).closest('.timeline-marker')) return
              const rect = event.currentTarget.getBoundingClientRect()
              const time = (event.clientX - rect.left - labelWidth) / pxPerSecond
              setPlayhead(time)
              void playScrubGrain(time, clips, assets)
            }}
          >
            {ticks.map((tick) => (
              <span key={tick} className="tick" style={{ left: labelWidth + tick * pxPerSecond }}>
                {formatTick(tick)}
              </span>
            ))}
            {inPoint != null && outPoint != null ? (
              <div
                className="inout-range"
                data-testid="inout-range"
                style={{
                  left: labelWidth + inPoint * pxPerSecond,
                  width: Math.max(2, (outPoint - inPoint) * pxPerSecond),
                }}
              />
            ) : null}
            {markers.map((marker) => (
              <button
                key={marker.id}
                type="button"
                className={`timeline-marker ${selectedMarkerId === marker.id ? 'selected' : ''}`}
                data-at-start={marker.time <= 0.001 ? 'true' : undefined}
                data-testid="timeline-marker"
                title={`${marker.label} (${marker.time.toFixed(2)}s)`}
                aria-label={`${marker.label} at ${marker.time.toFixed(2)} s`}
                style={{
                  left: markerLeftPx(
                    markerPreview?.id === marker.id ? markerPreview.time : marker.time,
                    pxPerSecond,
                    labelWidth,
                    layoutMode === 'phone' ? 16 : 80,
                  ),
                  ['--marker-color' as string]: marker.color,
                }}
                onPointerDown={(event) => {
                  event.stopPropagation()
                  selectMarker(marker.id)
                  markerDragRef.current = {
                    markerId: marker.id,
                    originX: event.clientX,
                    originTime: marker.time,
                    moved: false,
                  }
                  event.currentTarget.setPointerCapture(event.pointerId)
                }}
                onPointerMove={(event) => {
                  const drag = markerDragRef.current
                  if (!drag || drag.markerId !== marker.id) return
                  const deltaPx = event.clientX - drag.originX
                  if (Math.abs(deltaPx) > 2) drag.moved = true
                  if (drag.moved) {
                    setMarkerPreview({ id: marker.id, time: Math.max(0, drag.originTime + deltaPx / pxPerSecond) })
                  }
                }}
                onPointerUp={(event) => {
                  setMarkerPreview(null)
                  const drag = markerDragRef.current
                  markerDragRef.current = null
                  if (!drag) return
                  if (!drag.moved) {
                    setPlaying(false)
                    setPlayhead(marker.time)
                  } else {
                    moveMarker(marker.id, drag.originTime + (event.clientX - drag.originX) / pxPerSecond)
                  }
                }}
                onPointerCancel={() => {
                  markerDragRef.current = null
                  setMarkerPreview(null)
                }}
              >
                <span className="timeline-marker-label">{marker.label}</span>
              </button>
            ))}
          </div>
          {tracks.map((track) => (
            <div className={`track-row ${track.collapsed ? 'collapsed' : ''}`} key={track.id} style={{ minHeight: trackRowHeight(track) }}>
              <div
                className={`track-label ${selectedTrackId === track.id ? 'selected' : ''} ${track.locked ? 'locked' : ''}`}
                style={track.color ? { boxShadow: `inset 3px 0 0 ${track.color}` } : undefined}
                title={track.name}
                onClick={() => selectTrack(track.id)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  setMenu({ x: event.clientX, y: event.clientY, clipId: null, trackId: track.id, time: -1 })
                }}
                onPointerDown={(event) => {
                  startLongPress(event, (x, y) => setMenu({ x, y: y + 28, clipId: null, trackId: track.id, time: -1, openedAt: performance.now() }))
                }}
                onPointerMove={moveLongPress}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
              >
                <Icon name={TRACK_ICONS[track.kind]} size={15} />
                <span>{trackLabelText(track.name, layoutMode)}</span>
                <button type="button" className="btn btn-quiet track-mix-btn" data-testid={`track-collapse-${track.id}`} aria-pressed={Boolean(track.collapsed)} aria-label={track.collapsed ? `Expand ${track.name}` : `Collapse ${track.name}`} onClick={(event) => { event.stopPropagation(); toggleTrackCollapsed(track.id) }}>{track.collapsed ? '+' : '–'}</button>
                <button type="button" className="btn btn-quiet track-mix-btn" data-testid={`track-height-${track.id}`} aria-label={`Change height of ${track.name}`} onClick={(event) => { event.stopPropagation(); setTrackHeight(track.id, nextTrackHeight(trackRowHeight(track))) }}>H</button>
                <span className="track-mix">
                  <button type="button" className="btn btn-quiet track-mix-btn" data-testid={`track-lock-${track.id}`} aria-pressed={Boolean(track.locked)} aria-label={track.locked ? `Unlock ${track.name}` : `Lock ${track.name}`} title={track.locked ? `Unlock ${track.name}` : `Lock ${track.name}`} onClick={(event) => { event.stopPropagation(); toggleTrackLock(track.id) }}><Icon name={track.locked ? 'unlock' : 'lock'} size={12} /></button>
                  {track.kind !== 'audio' ? (
                    <button type="button" className="btn btn-quiet track-mix-btn track-hide-btn" data-testid={`track-hide-${track.id}`} aria-pressed={Boolean(track.hidden)} aria-label={track.hidden ? `Show ${track.name}` : `Hide ${track.name}`} title={track.hidden ? `Show ${track.name}` : `Hide ${track.name}`} onClick={(event) => { event.stopPropagation(); toggleTrackHide(track.id) }}><Icon name={track.hidden ? 'show' : 'hide'} size={12} /></button>
                  ) : null}
                  <button type="button" className="btn btn-quiet track-mix-btn track-remove-btn" data-testid={`track-remove-${track.id}`} aria-label={`Delete ${track.name}`} title={`Delete ${track.name}`} onClick={(event) => { event.stopPropagation(); removeTrack(track.id) }}><Icon name="trash" size={12} /></button>
                </span>
                {track.kind !== 'text' ? (
                  <span className="track-mix">
                    <button
                      type="button"
                      className="btn btn-quiet track-mix-btn"
                      data-testid={`track-mute-${track.id}`}
                      aria-pressed={Boolean(track.muted)}
                      aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                      title={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                      onClick={() => toggleTrackMute(track.id)}
                    >
                      <Icon name={track.muted ? 'muted' : 'volume'} size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet track-mix-btn"
                      data-testid={`track-solo-${track.id}`}
                      aria-pressed={Boolean(track.solo)}
                      aria-label={track.solo ? `Unsolo ${track.name}` : `Solo ${track.name}`}
                      title={track.solo ? `Unsolo ${track.name}` : `Solo ${track.name}. Alt-click to solo only this track.`}
                      onClick={(event) => toggleTrackSolo(track.id, event.altKey)}
                    >
                      <Icon name="solo" size={12} />
                    </button>
                  </span>
                ) : null}
              </div>
              <div
                className="track-lane"
                data-track={track.kind}
                style={{
                  backgroundImage: `repeating-linear-gradient(90deg, transparent, transparent ${Math.max(1, pxPerSecond - 1)}px, rgba(255, 255, 255, 0.04) ${pxPerSecond}px)`,
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({
                    x: event.clientX,
                    y: event.clientY,
                    clipId: null,
                    trackId: track.id,
                    time: timeFromEvent(event, event.currentTarget),
                  })
                }}
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  selectClip(null)
                  selectMarker(null)
                  setPlaying(false)
                  setPlayhead(timeFromEvent(event, event.currentTarget))
                  if (event.pointerType === 'touch') return
                  const inner = innerRef.current
                  if (inner) {
                    const rect = inner.getBoundingClientRect()
                    marqueeRef.current = {
                      originX: event.clientX - rect.left,
                      originY: event.clientY - rect.top,
                      moved: false,
                    }
                  }
                }}
              >
                {clips
                  .filter((clip) => clip.trackId === track.id)
                  .map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id) || selectedClipId === clip.id
                    const hasVisualFade = supportsVisualFade(clip.kind)
                    const { fadeIn, fadeOut } = hasVisualFade
                      ? clampFades(clip.fadeIn, clip.fadeOut, clip.duration)
                      : { fadeIn: 0, fadeOut: 0 }
                    const clipWidthPx = Math.max(clip.duration * pxPerSecond, 16)
                    const fadeInPx = Math.min(fadeIn * pxPerSecond, clipWidthPx)
                    const fadeOutPx = Math.min(fadeOut * pxPerSecond, clipWidthPx)
                    return (
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${clipDisplayName(clip, assets)}${clip.labelColor ? `, ${clipLabelName(clip.labelColor, labelNames)}` : ''}${clip.disabled ? ', disabled' : ''}, ${clip.kind} at ${clip.start.toFixed(3)} s`}
                      key={clip.id}
                      onClick={(event) => {
                        // Pointer presses are handled in onPointerDown; detail is 0 for keyboard activation.
                        if (event.detail !== 0) return
                        selectClip(
                          clip.id,
                          event.shiftKey ? 'range' : event.metaKey || event.ctrlKey ? 'toggle' : 'replace',
                        )
                      }}
                      className={`clip ${isSelected ? 'selected' : ''} ${clipWidthPx < 88 ? 'narrow' : ''} ${clip.disabled ? 'disabled' : ''} ${clip.groupId ? 'grouped' : ''} ${labelFilter.length > 0 && !labelFilter.includes(clip.labelColor ?? 'unlabelled') && !(labelFilter.includes('unlabelled') && !clip.labelColor) ? 'dimmed' : ''}`}
                      data-testid={`clip-${clip.kind}`}
                      style={{
                        ['--clip-start' as string]: `${clip.start * pxPerSecond}px`,
                        width: clipWidthPx,
                        height: Math.max(16, trackRowHeight(track) - 12),
                        background: clipColor(clip),
                        color: clip.labelColor ? labelTextColor(clip.labelColor) : undefined,
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        if (!isSelected) selectClip(clip.id)
                        setMenu({ x: event.clientX, y: event.clientY, clipId: clip.id, trackId: track.id, time: clip.start })
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        startLongPress(event, (x, y) => {
                          if (!isSelected) selectClip(clip.id)
                          setMenu({ x, y: y + 28, clipId: clip.id, trackId: track.id, time: clip.start, openedAt: performance.now() })
                        })
                        if (tool === 'blade') {
                          const lane = event.currentTarget.parentElement
                          if (lane) splitClipAt(clip.id, timeFromEvent(event, lane), event.shiftKey)
                          return
                        }
                        const modeModifier = event.shiftKey
                          ? 'range'
                          : (event.metaKey || event.ctrlKey)
                            ? 'toggle'
                            : 'replace'
                        if (modeModifier !== 'replace' || !isSelected) {
                          selectClip(clip.id, modeModifier)
                        }
                        if (modeModifier !== 'replace') return

                        const target = event.target as HTMLElement
                        const handle = target.dataset.handle
                        const mode =
                          tool === 'slip'
                            ? 'slip'
                            : tool === 'slide'
                              ? 'slide'
                              : tool === 'roll'
                                ? 'roll'
                                : handle === 'fade-in'
                                  ? 'fade-in'
                                  : handle === 'fade-out'
                                    ? 'fade-out'
                                    : handle === 'start'
                                      ? 'start'
                                      : handle === 'end'
                                        ? 'end'
                                        : 'move'
                        const activeIds = isSelected && selectedClipIds.length > 0 ? selectedClipIds : [clip.id]
                        const groupOrigins = clips
                          .filter((item) => activeIds.includes(item.id))
                          .map((item) => ({ id: item.id, start: item.start }))
                        dragRef.current = {
                          clipId: clip.id,
                          mode,
                          originX: event.clientX,
                          originStart: clip.start,
                          originEnd: clip.start + clip.duration,
                          originFadeIn: fadeIn,
                          originFadeOut: fadeOut,
                          originTrimIn: clip.trimIn,
                          groupOrigins,
                          beforeClips: clips.map((item) => ({ ...item })),
                        }
                        event.currentTarget.setPointerCapture(event.pointerId)
                      }}
                      onPointerMove={(event) => {
                        moveLongPress(event)
                        const drag = dragRef.current
                        if (!drag || drag.clipId !== clip.id) return
                        const delta = (event.clientX - drag.originX) / pxPerSecond
                        if (drag.mode === 'slip') {
                          // SlipClip shifts the current trim, so pass the change from the current trim
                          // to the trim measured from the drag origin. Otherwise the slip accumulates.
                          const current = useProjectStore.getState().clips.find((item) => item.id === clip.id)
                          if (current) slipClip(clip.id, drag.originTrimIn + delta - current.trimIn)
                        } else if (drag.mode === 'slide') {
                          slideClip(clip.id, drag.originStart + delta)
                        } else if (drag.mode === 'roll') {
                          const next = clips
                            .filter((item) => item.trackId === clip.trackId && item.start >= clip.start + clip.duration - 0.001)
                            .sort((a, b) => a.start - b.start)[0]
                          if (next) rollTrim(clip.id, next.id, drag.originEnd + delta)
                        } else if (drag.mode === 'move') {
                          if (drag.groupOrigins.length > 1) {
                            const minOrigin = Math.min(...drag.groupOrigins.map((item) => item.start))
                            const clampedDelta = Math.max(delta, -minOrigin)
                            moveClips(
                              drag.groupOrigins.map((item) => ({
                                id: item.id,
                                start: item.start + clampedDelta,
                              })),
                            )
                          } else {
                            moveClip(clip.id, drag.originStart + delta)
                          }
                        } else if (drag.mode === 'start') {
                          trimClip(clip.id, 'start', drag.originStart + delta)
                        } else if (drag.mode === 'end') {
                          trimClip(clip.id, 'end', drag.originEnd + delta)
                        } else if (drag.mode === 'fade-in') {
                          setClipFade(clip.id, 'in', drag.originFadeIn + delta)
                        } else {
                          setClipFade(clip.id, 'out', drag.originFadeOut - delta)
                        }
                      }}
                      onPointerUp={() => {
                        cancelLongPress()
                        finishDrag()
                      }}
                      onPointerCancel={() => {
                        cancelLongPress()
                        finishDrag()
                      }}
                    >
                      {hasVisualFade && fadeInPx > 0 ? (
                        <span
                          className="clip-fade-ramp in"
                          aria-hidden="true"
                          style={{ width: fadeInPx }}
                        />
                      ) : null}
                      {hasVisualFade && fadeOutPx > 0 ? (
                        <span
                          className="clip-fade-ramp out"
                          aria-hidden="true"
                          style={{ width: fadeOutPx }}
                        />
                      ) : null}
                      <span className="clip-handle start" data-handle="start" />
                      {hasVisualFade ? (
                        <span
                          className="clip-fade-handle in"
                          data-handle="fade-in"
                          data-testid="fade-in-handle"
                          title={`Drag to adjust fade in (${fadeIn.toFixed(2)}s)`}
                          style={{
                            left: `clamp(18px, ${Math.max(fadeInPx - 6, 18)}px, calc(100% - 36px))`,
                          }}
                        />
                      ) : null}
                      <ClipFilmstrip
                        clip={clip}
                        asset={assets.find((item) => item.id === clip.assetId)}
                        width={clipWidthPx}
                      />
                      <ClipWaveform
                        clip={clip}
                        asset={assets.find((item) => item.id === clip.assetId)}
                        width={clipWidthPx}
                      />
                      <span className="clip-label">
                        {clip.kind === 'text' ? clip.text : clipDisplayName(clip, assets)}
                        {clip.labelColor && clipWidthPx >= 120 ? ` · ${clipLabelName(clip.labelColor, labelNames)}` : ''}
                      </span>
                      {hasVisualFade ? (
                        <span
                          className="clip-fade-handle out"
                          data-handle="fade-out"
                          data-testid="fade-out-handle"
                          title={`Drag to adjust fade out (${fadeOut.toFixed(2)}s)`}
                          style={{
                            right: `clamp(18px, ${Math.max(fadeOutPx - 6, 18)}px, calc(100% - 36px))`,
                          }}
                        />
                      ) : null}
                      <span className="clip-handle end" data-handle="end" />
                    </button>
                    )
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {bladeX != null && tool === 'blade' ? <div className="blade-line" style={{ left: bladeX }} /> : null}
      {snapGuide != null ? <div className="snap-guide" data-testid="snap-guide" style={{ left: labelWidth + snapGuide * pxPerSecond }} /> : null}
      {menu ? (
        <ClipContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          openedAt={menu.openedAt}
          actions={menu.clipId ? [
            { id: 'split', label: 'Split at playhead', onSelect: () => useProjectStore.getState().splitSelected() },
            { id: 'disable', label: 'Disable / enable clip', onSelect: () => toggleClipDisabled() },
            { id: 'select-label', label: 'Select clips with this label', onSelect: () => selectClipsByLabel() },
            { id: 'delete', label: 'Delete', onSelect: () => deleteSelected() },
            { id: 'duplicate', label: 'Duplicate', onSelect: () => duplicateSelected() },
            { id: 'copy', label: 'Copy', onSelect: () => copySelected() },
            { id: 'detach', label: 'Detach audio', onSelect: () => detachAudio(menu.clipId ?? undefined) },
            { id: 'restore', label: 'Restore audio', onSelect: () => restoreAudio(menu.clipId ?? undefined) },
            { id: 'link', label: 'Link clips', onSelect: () => linkSelected() },
            { id: 'unlink', label: 'Unlink clips', onSelect: () => unlinkSelected() },
            { id: 'copy-attrs', label: 'Copy attributes', onSelect: () => copyAttributes() },
            { id: 'paste-attrs', label: 'Paste attributes', onSelect: () => pasteAttributes() },
            { id: 'reverse', label: 'Reverse clip', onSelect: () => reverseSelected() },
          ] : menu.time < 0 ? [
            { id: 'move-track-up', label: 'Move track up', onSelect: () => moveTrack(menu.trackId, -1) },
            { id: 'move-track-down', label: 'Move track down', onSelect: () => moveTrack(menu.trackId, 1) },
            ...(tracks.find((track) => track.id === menu.trackId)?.kind !== 'audio'
              ? [{
                  id: 'toggle-track-hide',
                  label: tracks.find((track) => track.id === menu.trackId)?.hidden ? 'Show track' : 'Hide track',
                  onSelect: () => toggleTrackHide(menu.trackId),
                }]
              : []),
            { id: 'remove-track', label: 'Delete track', onSelect: () => removeTrack(menu.trackId) },
            ...CLIP_LABELS.map((label) => ({
              id: `track-color-${label.id}`,
              label: `Colour track ${clipLabelName(label.hex, labelNames)}`,
              onSelect: () => setTrackColor(menu.trackId, label.hex),
            })),
            { id: 'clear-track-color', label: 'Clear track colour', onSelect: () => setTrackColor(menu.trackId, null) },
          ] : [
            { id: 'close-gap', label: 'Close gap', onSelect: () => closeGap(menu.trackId, menu.time) },
          ]}
        />
      ) : null}
    </section>
  )
}
