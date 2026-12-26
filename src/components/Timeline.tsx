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
  const playhead = useProjectStore((state) => state.playhead)
  const pxPerSecond = useProjectStore((state) => state.pxPerSecond)
  const setPxPerSecond = useProjectStore((state) => state.setPxPerSecond)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const selectClip = useProjectStore((state) => state.selectClip)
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
    changed: boolean
  } | null>(null)

  const tickStep = pxPerSecond < 30 ? 5 : pxPerSecond < 50 ? 2 : 1
  const ticks = useMemo(() => {
    const total = Math.ceil(totalDuration + 4)
    const values: number[] = []
    for (let t = 0; t <= total; t += tickStep) {
      values.push(t)
    }
    return values
  }, [totalDuration, tickStep])

  const fitToScreen = () => {
    const containerWidth = scrollRef.current?.clientWidth ?? 800
    const available = Math.max(200, containerWidth - 148 - 32)
    setPxPerSecond(available / totalDuration)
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
        <button className="btn" data-testid="split-clip" onClick={splitSelected}>
          Split at playhead
        </button>
        <button className="btn" data-testid="delete-clip" onClick={deleteSelected}>
          Delete
        </button>
        <button className="btn" data-testid="add-text" onClick={addTextOverlay}>
          Add Text Overlay
        </button>
        <button
          className="btn"
          data-testid="zoom-out"
          onClick={() => setPxPerSecond(pxPerSecond / 1.25)}
          aria-label="Zoom timeline out"
        >
          −
        </button>
        <button
          className="btn"
          data-testid="zoom-in"
          onClick={() => setPxPerSecond(pxPerSecond * 1.25)}
          aria-label="Zoom timeline in"
        >
          +
        </button>
        <label className="zoom-label">
          Zoom
          <input
            type="range"
            min={20}
            max={240}
            step="any"
            value={pxPerSecond}
            onChange={(event) => setPxPerSecond(Number(event.target.value))}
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
          Drag clips to move • drag edges to trim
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
              const lane = event.currentTarget
              const rect = lane.getBoundingClientRect()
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
                  setPlaying(false)
                  setPlayhead(timeFromEvent(event, event.currentTarget))
                }}
              >
                {clips
                  .filter((clip) => clip.trackId === track.id)
                  .map((clip) => (
                    <div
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
                          changed: false,
                        }
                        event.currentTarget.setPointerCapture(event.pointerId)
                      }}
                      onPointerMove={(event) => {
                        const drag = dragRef.current
                        if (!drag || drag.clipId !== clip.id) return
                        const delta = (event.clientX - drag.originX) / pxPerSecond
                        if (Math.abs(delta) > 0.001) {
                          drag.changed = true
                        }
                        if (drag.mode === 'move') {
                          moveClip(clip.id, drag.originStart + delta)
                        } else if (drag.mode === 'start') {
                          trimClip(clip.id, 'start', drag.originStart + delta)
                        } else {
                          trimClip(clip.id, 'end', drag.originEnd + delta)
                        }
                      }}
                      onPointerUp={() => {
                        const drag = dragRef.current
                        dragRef.current = null
                        if (drag?.changed) {
                          commitHistorySnapshot(drag.beforeClips)
                        }
                        persist()
                      }}
                      onPointerCancel={() => {
                        const drag = dragRef.current
                        dragRef.current = null
                        if (drag?.changed) {
                          commitHistorySnapshot(drag.beforeClips)
                        }
                        persist()
                      }}
                    >
                      <span className="clip-handle start" data-handle="start" />
                      {clip.kind === 'text' ? clip.text : clip.name}
                      <span className="clip-handle end" data-handle="end" />
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
