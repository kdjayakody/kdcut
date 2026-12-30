import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { loadGuideSettings, saveGuideSettings, snapNormalized, guideSnapTargets, type GuideSettings } from '../lib/guides'
import { hitTextClip, textClipBox } from '../lib/textHit'
import { mediaRuntime } from '../engine/runtime'
import { previewScheduler } from '../lib/decodeScheduler'
import { collectNeighborFrames } from '../lib/neighborFrames'
import { switchMulticamAngle } from '../lib/deviceActions'
import { advancePlayhead, PREVIEW_RATES } from '../lib/playback'
import { formatTimecode } from '../lib/time'
import { useFileDrop } from '../lib/useFileDrop'
import { useProjectStore } from '../store/projectStore'
import { AudioMeter } from './AudioMeter'
import { ColorScopes } from './ColorScopes'
import { VoiceoverRecorder } from './VoiceoverRecorder'
import { Icon } from './Icon'
import { ImportButton } from './ImportButton'
import { Range } from './Range'

function EmptyState() {
  const assets = useProjectStore((state) => state.assets)
  const busy = useProjectStore((state) => Boolean(state.busyLabel))
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)

  if (assets.length > 0) {
    return (
      <div className="empty-state" data-testid="empty-state">
        <h2>Your timeline is empty</h2>
        <p>Add your imported media to start editing.</p>
        <div className="empty-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => assets.forEach((asset) => addAssetToTimeline(asset.id))}
          >
            <Icon name="plus" />
            Add all media
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="empty-state" data-testid="empty-state">
      <h2>Start with a video, photo or sound</h2>
      <p>Drop files here or import them. Nothing is uploaded.</p>
      <div className="empty-actions">
        <ImportButton className="btn btn-primary">
          <Icon name="import" />
          Import files
        </ImportButton>
        <button
          type="button"
          className="btn"
          data-testid="empty-load-sample"
          disabled={busy}
          onClick={() => void loadSampleProject()}
        >
          Load sample project
        </button>
      </div>
    </div>
  )
}

export function Preview() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const width = useProjectStore((state) => state.width)
  const height = useProjectStore((state) => state.height)
  const clips = useProjectStore((state) => state.clips)
  const assets = useProjectStore((state) => state.assets)
  const tracks = useProjectStore((state) => state.tracks)
  const playing = useProjectStore((state) => state.playing)
  const playbackRate = useProjectStore((state) => state.playbackRate)
  const loopPlayback = useProjectStore((state) => state.loopPlayback)
  const previewRate = useProjectStore((state) => state.previewRate)
  const playhead = useProjectStore((state) => state.playhead)
  const volume = useProjectStore((state) => state.volume)
  const muted = useProjectStore((state) => state.muted)
  const duration = useProjectStore((state) => state.duration)
  const transitions = useProjectStore((state) => state.transitions)
  const [showScopes, setShowScopes] = useState(false)
  const [guides, setGuides] = useState<GuideSettings>(loadGuideSettings)
  const dragText = useRef<{ id: string; session: symbol } | null>(null)
  const updateClip = useProjectStore((state) => state.updateClip)
  const selectClip = useProjectStore((state) => state.selectClip)
  const frameRate = useProjectStore((state) => state.frameRate)
  const seekLimit = useProjectStore((state) => state.seekLimit)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const toggleLoop = useProjectStore((state) => state.toggleLoop)
  const setPreviewRate = useProjectStore((state) => state.setPreviewRate)
  const setPlayhead = useProjectStore((state) => state.setPlayhead)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const setVolume = useProjectStore((state) => state.setVolume)
  const toggleMute = useProjectStore((state) => state.toggleMute)
  const stepFrame = useProjectStore((state) => state.stepFrame)
  const { dragging, dropHandlers } = useFileDrop()

  useEffect(() => {
    if (playing) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    mediaRuntime.sync(clips, assets, playhead, false, volume, muted, 1, tracks, transitions)
    mediaRuntime.draw(ctx, clips, assets, playhead, width, height, tracks, undefined, { transitions })
    previewScheduler.cancelStale()
    void previewScheduler.prepareTimeline(clips, assets, playhead).then(async (frames) => {
      const latest = useProjectStore.getState()
      if (latest.playing) return
      const neighbors = await collectNeighborFrames(previewScheduler, latest.clips, latest.assets, latest.playhead, latest.frameRate)
      mediaRuntime.draw(ctx, latest.clips, latest.assets, latest.playhead, latest.width, latest.height, latest.tracks, frames, { transitions: latest.transitions, neighbors })
    }).catch(() => undefined)
    previewScheduler.prefetch(clips, assets, playhead, frameRate)

    const redraw = () => {
      const latest = useProjectStore.getState()
      mediaRuntime.draw(
        ctx,
        latest.clips,
        latest.assets,
        latest.playhead,
        latest.width,
        latest.height,
        latest.tracks,
        undefined,
        { transitions: latest.transitions },
      )
      void previewScheduler.prepareTimeline(latest.clips, latest.assets, latest.playhead).then(async (frames) => {
        if (useProjectStore.getState().playing) return
        const neighbors = await collectNeighborFrames(previewScheduler, latest.clips, latest.assets, latest.playhead, latest.frameRate)
        mediaRuntime.draw(
          ctx,
          latest.clips,
          latest.assets,
          latest.playhead,
          latest.width,
          latest.height,
          latest.tracks,
          frames,
          { transitions: latest.transitions, neighbors },
        )
      }).catch(() => undefined)
    }

    const elements = mediaRuntime.getMediaElements()
    const images = mediaRuntime.getImageElements()
    for (const el of elements) {
      el.addEventListener('seeked', redraw)
      el.addEventListener('loadeddata', redraw)
      el.addEventListener('canplay', redraw)
    }
    for (const image of images) {
      image.addEventListener('load', redraw)
    }
    return () => {
      for (const el of elements) {
        el.removeEventListener('seeked', redraw)
        el.removeEventListener('loadeddata', redraw)
        el.removeEventListener('canplay', redraw)
      }
      for (const image of images) {
        image.removeEventListener('load', redraw)
      }
    }
  }, [playing, clips, assets, playhead, volume, muted, width, height, tracks, frameRate, transitions])

  useEffect(() => {
    if (!playing) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let frame = 0
    let last = performance.now()

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now

      const current = useProjectStore.getState()
      if (current.playing) {
        const total = Math.max(
          current.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0),
          1,
        )
        const advanced = advancePlayhead({
          playhead: current.playhead,
          dt,
          rate: current.playbackRate,
          duration: total,
          loop: current.loopPlayback,
        })
        useProjectStore.setState({
          playhead: advanced.playhead,
          playing: advanced.playing,
          playbackRate: advanced.playing ? advanced.rate : 1,
        })
      }

      const latest = useProjectStore.getState()
      mediaRuntime.sync(
        latest.clips,
        latest.assets,
        latest.playhead,
        latest.playing,
        latest.volume,
        latest.muted,
        latest.playbackRate,
        latest.tracks,
        latest.transitions,
      )
      mediaRuntime.draw(ctx, latest.clips, latest.assets, latest.playhead, latest.width, latest.height, latest.tracks, undefined, { transitions: latest.transitions })
      previewScheduler.prefetch(latest.clips, latest.assets, latest.playhead, latest.frameRate)
      if (latest.playing) {
        frame = requestAnimationFrame(tick)
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const clipDuration = duration()
  const totalDuration = Math.max(clipDuration, seekLimit())
  const clampedPlayhead = Math.min(playhead, totalDuration)

  return (
    <section className="preview-column">
      <div className={`preview-stage ${dragging ? 'drop-active' : ''}`} {...dropHandlers}>
        <div
          className="preview-frame"
          style={{
            aspectRatio: `${width} / ${height}`,
            ['--preview-ratio' as string]: width / height,
          }}
        >
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            data-testid="preview-canvas"
            onPointerDown={(event: ReactPointerEvent<HTMLCanvasElement>) => {
              const canvas = event.currentTarget
              const rect = canvas.getBoundingClientRect()
              const nx = (event.clientX - rect.left) / rect.width
              const ny = (event.clientY - rect.top) / rect.height
              const measure = (text: string, fontSize: number) => {
                const ctx = canvas.getContext('2d')
                if (!ctx) return text.length * fontSize * 0.6
                ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
                return ctx.measureText(text).width
              }
              const boxes = clips
                .filter((clip) => clip.kind === 'text' && playhead >= clip.start && playhead < clip.start + clip.duration)
                .map((clip) => textClipBox(clip, width, height, measure))
              const hit = hitTextClip(boxes, nx, ny)
              if (!hit) return
              selectClip(hit.clipId)
              dragText.current = { id: hit.clipId, session: Symbol('text-drag') }
              canvas.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event: ReactPointerEvent<HTMLCanvasElement>) => {
              const drag = dragText.current
              if (!drag) return
              const canvas = event.currentTarget
              const rect = canvas.getBoundingClientRect()
              let nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
              let ny = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
              const targets = guideSnapTargets(guides)
              nx = snapNormalized(nx, targets.x).value
              ny = snapNormalized(ny, targets.y).value
              updateClip(drag.id, { x: nx, y: ny }, drag.session)
            }}
            onPointerUp={() => {
              dragText.current = null
            }}
          />
          <div className="preview-guides" aria-hidden="true">
            {guides.center ? <><span className="guide-v" style={{ left: '50%' }} /><span className="guide-h" style={{ top: '50%' }} /></> : null}
            {guides.thirds ? <><span className="guide-v" style={{ left: '33.333%' }} /><span className="guide-v" style={{ left: '66.666%' }} /><span className="guide-h" style={{ top: '33.333%' }} /><span className="guide-h" style={{ top: '66.666%' }} /></> : null}
            {guides.titleSafe ? <span className="guide-safe" /> : null}
            {guides.platformSafe && height > width ? <span className="guide-platform" /> : null}
          </div>
        </div>
        {clips.length === 0 ? <EmptyState /> : null}
        {showScopes ? <ColorScopes canvasRef={canvasRef} /> : null}
        {clips.some((clip) => clip.multicamGroupId) ? (
          <div className="multicam-grid" data-testid="multicam-grid">
            {[...new Set(clips.filter((clip) => clip.multicamGroupId).map((clip) => clip.multicamAngle ?? 1))]
              .sort((a, b) => a - b)
              .map((angle) => (
                <button
                  key={angle}
                  type="button"
                  className="btn"
                  data-testid={`multicam-angle-${angle}`}
                  onClick={() => switchMulticamAngle(angle)}
                >
                  Angle {angle}
                </button>
              ))}
          </div>
        ) : null}
      </div>
      <div className="preview-tools">
        <button type="button" className="btn btn-quiet" data-testid="toggle-scopes" aria-pressed={showScopes} onClick={() => setShowScopes((value) => !value)}>
          Scopes
        </button>
        <VoiceoverRecorder />
        {([
          ['center', 'Center'],
          ['thirds', 'Thirds'],
          ['titleSafe', 'Title safe'],
          ['platformSafe', '9:16 safe'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="btn btn-quiet"
            aria-pressed={guides[key]}
            data-testid={`guide-${key}`}
            onClick={() => {
              const next = { ...guides, [key]: !guides[key] }
              setGuides(next)
              saveGuideSettings(next)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="transport">
        <Range
          id="scrub-playhead"
          name="scrub-playhead"
          className="scrub"
          min={0}
          max={totalDuration}
          step={0.01}
          value={clampedPlayhead}
          onChange={(event) => {
            setPlaying(false)
            setPlayhead(Number(event.target.value))
          }}
          aria-label="Scrub playhead"
          aria-valuetext={formatTimecode(clampedPlayhead, frameRate)}
        />
        <div className="timecode" data-testid="timecode">
          <span>{formatTimecode(playhead, frameRate)}</span>
          <span className="timecode-total">
            <span className="timecode-slash"> / </span>
            {formatTimecode(clipDuration, frameRate)}
          </span>
          {playing && playbackRate !== previewRate ? (
            <span className="speed-pill" data-testid="playback-rate">
              {playbackRate}×
            </span>
          ) : null}
        </div>
        <div className="transport-buttons">
          <button
            type="button"
            className="btn btn-quiet btn-icon"
            aria-label="Stop and go to start"
            title="Stop and go to start"
            onClick={() => {
              setPlaying(false)
              setPlayhead(0)
            }}
          >
            <Icon name="start" />
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-icon step"
            aria-label="Back one frame"
            title="Back one frame (←)"
            onClick={() => stepFrame(-1)}
          >
            <Icon name="back" />
          </button>
          <button
            type="button"
            className="btn btn-primary btn-icon play"
            data-testid="play-pause"
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            onClick={togglePlay}
          >
            <Icon name={playing ? 'pause' : 'play'} size={20} />
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-icon step"
            aria-label="Forward one frame"
            title="Forward one frame (→)"
            onClick={() => stepFrame(1)}
          >
            <Icon name="forward" />
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-icon"
            data-testid="loop-toggle"
            aria-label={loopPlayback ? 'Disable loop playback' : 'Enable loop playback'}
            aria-pressed={loopPlayback}
            title={loopPlayback ? 'Loop playback on' : 'Loop playback off'}
            onClick={toggleLoop}
          >
            <Icon name="loop" />
          </button>
          <label className="preview-rate">
            <span className="sr-only">Preview speed</span>
            <select
              id="preview-rate"
              name="preview-rate"
              data-testid="preview-rate"
              aria-label="Preview speed"
              value={previewRate}
              onChange={(event) => setPreviewRate(Number(event.target.value))}
            >
              {PREVIEW_RATES.map((rate) => (
                <option key={rate} value={rate}>{rate}×</option>
              ))}
            </select>
          </label>
        </div>
        <AudioMeter />
        <div className="transport-volume">
          <button
            type="button"
            className="btn btn-quiet btn-icon"
            onClick={toggleMute}
            data-testid="mute-button"
            aria-label={muted ? 'Unmute' : 'Mute'}
            title={muted ? 'Unmute' : 'Mute'}
          >
            <Icon name={muted ? 'muted' : 'volume'} />
          </button>
          <Range
            id="preview-volume"
            name="preview-volume"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Volume"
            aria-valuetext={muted ? 'Muted' : `${Math.round(volume * 100)}%`}
          />
        </div>
      </div>
    </section>
  )
}
