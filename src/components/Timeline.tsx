import { rulerTicks } from '../lib/ruler'
import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'

function clipColor(clip: TimelineClip): string {
  if (clip.kind === 'audio') return '#0f766e'
  if (clip.kind === 'text') return '#b45309'
  if (clip.kind === 'image') return '#4338ca'
  return '#1d4ed8'
}

export function Timeline() {
  const tracks = useProjectStore((state) => state.tracks)
  const clips = useProjectStore((state) => state.clips)
  const markers = useProjectStore((state) => state.markers)
  const playhead = useProjectStore((state) => state.playhead)
  const pxPerSecond = useProjectStore((state) => state.pxPerSecond)
  const setPxPerSecond = useProjectStore((state) => state.setPxPerSecond)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const selectClip = useProjectStore((state) => state.selectClip)
  const selectMarker = useProjectStore((state) => state.selectMarker)
  const addMarker = useProjectStore((state) => state.addMarker)
  const moveMarker = useProjectStore((state) => state.moveMarker)
  const setPlayhead = useProjectStore((state) => state.setPlayhead)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const moveClip = useProjectStore((state) => state.moveClip)
  const trimClip = useProjectStore((state) => state.trimClip)
  const persist = useProjectStore((state) => state.persist)
  const splitSelected = useProjectStore((state) => state.splitSelected)
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const addTextOverlay = useProjectStore((state) => state.addTextOverlay)
  const scrollRef = useRef<HTMLDivElement>(null)
  const canUndo = useProjectStore((state) => state.past.length > 0)
  const canRedo = useProjectStore((state) => state.future.length > 0)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const commitHistorySnapshot = useProjectStore((state) => state.commitHistorySnapshot)

  const totalDuration = useMemo(
    () => Math.max(clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0), 1),
    [clips],
  )
  const laneWidth = Math.max(totalDuration * pxPerSecond + 240, 800)
  const dragRef = useRef<{
    clipId: string
    mode: 'move' | 'start' | 'end'
    originX: number
    originStart: number
    originEnd: number
    beforeClips: TimelineClip[]
  } | null>(null)
  const markerDragRef = useRef<{
    markerId: string
    originX: number
    originTime: number
    moved: boolean
  } | null>(null)

  const minimumZoom = Math.min(20, 200 / totalDuration, pxPerSecond)
  const tickStep = pxPerSecond < 30 ? 5 * Math.ceil(20 / pxPerSecond) : pxPerSecond < 50 ? 2 : 1
  const finishDrag = () => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    const before = drag.beforeClips.find((item) => item.id === drag.clipId)
    const after = useProjectStore.getState().clips.find((item) => item.id === drag.clipId)
    if (!before || !after) return
    // A drag against a limit or back to its origin must preserve redo.
    if (before.start === after.start && before.trimIn === after.trimIn && before.trimOut === after.trimOut) return
    commitHistorySnapshot(drag.beforeClips)
    persist()
  }

  const ticks = useMemo(() => rulerTicks(totalDuration, tickStep), [totalDuration, tickStep])

  const fitToScreen = () => {
    const containerWidth = scrollRef.current?.clientWidth ?? 800
    const available = Math.max(200, containerWidth - 148 - 32)
    setPxPerSecond(available / totalDuration, minimumZoom)
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0
    }
  }

  const timeFromEvent = (event: ReactPointerEvent | PointerEvent, lane: HTMLElement) => {
    const rect = lane.getBoundingClientRect()
    return Math.max(0, (event.clientX - rect.left) / pxPerSecond)
  }

  return (
    <section className="timeline">
      <div className="timeline-toolbar">
        <button
          className="btn"
          data-testid="undo-button"
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Ctrl/Cmd+Z)"
        >
          Undo
        </button>
        <button
          className="btn"
          data-testid="redo-button"
          onClick={redo}
          disabled={!canRedo}
          title="Redo (Ctrl/Cmd+Shift+Z)"
        >
          Redo
        </button>
        <button className="btn" data-testid="split-clip" disabled={!selectedClipId} onClick={splitSelected}>
          Split at playhead
        </button>
        <button className="btn" data-testid="delete-clip" disabled={!selectedClipId} onClick={deleteSelected}>
          Delete
        </button>
        <button className="btn" data-testid="add-text" onClick={addTextOverlay}>
          Add Text Overlay
        </button>
        <button
          className="btn"
          data-testid="add-marker"
          onClick={() => addMarker()}
          title="Add marker at playhead (M)"
        >
          + Marker
        </button>
        <button
          className="btn"
          disabled={pxPerSecond <= minimumZoom}
          data-testid="zoom-out"
          onClick={() => setPxPerSecond(pxPerSecond / 1.25, minimumZoom)}
          aria-label="Zoom timeline out"
        >
          −
        </button>
        <button
          className="btn"
          disabled={pxPerSecond >= 240}
          data-testid="zoom-in"
          onClick={() => setPxPerSecond(pxPerSecond * 1.25, minimumZoom)}
          aria-label="Zoom timeline in"
        >
          +
        </button>
        <label className="zoom-label">
          Zoom
          <input
            type="range"
            min={minimumZoom}
            max={240}
            step="any"
            value={pxPerSecond}
            onChange={(event) => setPxPerSecond(Number(event.target.value), minimumZoom)}
            aria-label="Timeline zoom"
            data-testid="timeline-zoom"
          />
        </label>
        <button
          className="btn"
          data-testid="zoom-fit"
          onClick={fitToScreen}
        >
          Fit
        </button>
        <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 'auto' }}>
          Drag edges to trim • ? for shortcuts
        </span>
      </div>
      <div className="timeline-scroll" ref={scrollRef}>
        <div className="timeline-inner" style={{ width: laneWidth + 148 }}>
          <div
            className="playhead"
            style={{ left: 148 + playhead * pxPerSecond }}
            data-testid="playhead"
          />
          <div
            className="ruler"
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('.timeline-marker')) return
              const lane = event.currentTarget
              const rect = lane.getBoundingClientRect()
              selectMarker(null)
              setPlaying(false)
              setPlayhead((event.clientX - rect.left - 148) / pxPerSecond)
            }}
          >
            {ticks.map((tick) => (
              <span
                key={tick}
                style={{
                  position: 'absolute',
                  left: 148 + tick * pxPerSecond,
                  top: 6,
                  color: 'var(--muted)',
                  fontSize: 11,
                }}
              >
                {tick}s
              </span>
            ))}
            {markers.map((marker) => (
              <button
                key={marker.id}
                type="button"
                className={`timeline-marker ${selectedMarkerId === marker.id ? 'selected' : ''}`}
                data-testid="timeline-marker"
                title={`${marker.label} (${marker.time.toFixed(2)}s)`}
                aria-label={`${marker.label} at ${marker.time.toFixed(2)} s`}
                style={{
                  left: 148 + marker.time * pxPerSecond,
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
                  moveMarker(marker.id, drag.originTime + deltaPx / pxPerSecond)
                }}
                onPointerUp={() => {
                  const drag = markerDragRef.current
                  markerDragRef.current = null
                  if (!drag) return
                  if (!drag.moved) {
                    setPlaying(false)
                    setPlayhead(marker.time)
                  } else {
                    persist()
                  }
                }}
                onPointerCancel={() => {
                  const drag = markerDragRef.current
                  markerDragRef.current = null
                  if (drag?.moved) persist()
                }}
              >
                <span className="timeline-marker-label">{marker.label}</span>
              </button>
            ))}
          </div>
          {tracks.map((track) => (
            <div className="track-row" key={track.id}>
              <div className="track-label">{track.name}</div>
              <div
                className="track-lane"
                data-track={track.kind}
                style={{
                  backgroundImage: `repeating-linear-gradient(90deg, transparent, transparent ${Math.max(1, pxPerSecond - 1)}px, rgba(255, 255, 255, 0.04) ${pxPerSecond}px)`,
                }}
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  selectClip(null)
                  selectMarker(null)
                  setPlaying(false)
                  setPlayhead(timeFromEvent(event, event.currentTarget))
                }}
              >
                {clips
                  .filter((clip) => clip.trackId === track.id)
                  .map((clip) => (
                    <button
                      type="button"
                      aria-pressed={selectedClipId === clip.id}
                      aria-label={`${clip.text?.trim() || clip.name}, ${clip.kind} at ${clip.start.toFixed(2)} s`}
                      onClick={() => selectClip(clip.id)}
                      key={clip.id}
                      className={`clip ${selectedClipId === clip.id ? 'selected' : ''}`}
                      data-testid={`clip-${clip.kind}`}
                      style={{
                        left: clip.start * pxPerSecond,
                        width: Math.max(clip.duration * pxPerSecond, 16),
                        background: clipColor(clip),
                      }}
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        selectClip(clip.id)
                        const target = event.target as HTMLElement
                        const mode = target.dataset.handle === 'start'
                          ? 'start'
                          : target.dataset.handle === 'end'
                            ? 'end'
                            : 'move'
                        dragRef.current = {
                          clipId: clip.id,
                          mode,
                          originX: event.clientX,
                          originStart: clip.start,
                          originEnd: clip.start + clip.duration,
                          beforeClips: clips.map((item) => ({ ...item })),
                        }
                        event.currentTarget.setPointerCapture(event.pointerId)
                      }}
                      onPointerMove={(event) => {
                        const drag = dragRef.current
                        if (!drag || drag.clipId !== clip.id) return
                        const delta = (event.clientX - drag.originX) / pxPerSecond
                        if (drag.mode === 'move') {
                          moveClip(clip.id, drag.originStart + delta)
                        } else if (drag.mode === 'start') {
                          trimClip(clip.id, 'start', drag.originStart + delta)
                        } else {
                          trimClip(clip.id, 'end', drag.originEnd + delta)
                        }
                      }}
                      onPointerUp={finishDrag}
                      onPointerCancel={finishDrag}
                    >
                      <span className="clip-handle start" data-handle="start" />
                      {clip.kind === 'text' ? clip.text : clip.name}
                      <span className="clip-handle end" data-handle="end" />
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
