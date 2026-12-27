import { useEffect, useRef } from 'react'
import { mediaRuntime } from '../engine/runtime'
import { formatTimecode } from '../lib/time'
import { useProjectStore } from '../store/projectStore'

export function Preview() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const width = useProjectStore((state) => state.width)
  const height = useProjectStore((state) => state.height)
  const clips = useProjectStore((state) => state.clips)
  const assets = useProjectStore((state) => state.assets)
  const playing = useProjectStore((state) => state.playing)
  const playbackRate = useProjectStore((state) => state.playbackRate)
  const playhead = useProjectStore((state) => state.playhead)
  const volume = useProjectStore((state) => state.volume)
  const muted = useProjectStore((state) => state.muted)
  const duration = useProjectStore((state) => state.duration)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const setPlayhead = useProjectStore((state) => state.setPlayhead)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const setVolume = useProjectStore((state) => state.setVolume)
  const toggleMute = useProjectStore((state) => state.toggleMute)

  useEffect(() => {
    if (playing) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    mediaRuntime.sync(clips, assets, playhead, false, volume, muted)
    mediaRuntime.draw(ctx, clips, assets, playhead, width, height)

    const redraw = () => {
      const latest = useProjectStore.getState()
      mediaRuntime.draw(
        ctx,
        latest.clips,
        latest.assets,
        latest.playhead,
        latest.width,
        latest.height,
      )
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
  }, [playing, clips, assets, playhead, volume, muted, width, height])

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
        const next = current.playhead + dt * current.playbackRate
        const total = Math.max(
          current.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0),
          1,
        )
        if (current.playbackRate > 0 && next >= total) {
          useProjectStore.setState({ playhead: total, playing: false, playbackRate: 1 })
        } else if (current.playbackRate < 0 && next <= 0) {
          useProjectStore.setState({ playhead: 0, playing: false, playbackRate: 1 })
        } else {
          useProjectStore.setState({ playhead: next })
        }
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
      )
      mediaRuntime.draw(ctx, latest.clips, latest.assets, latest.playhead, latest.width, latest.height)
      if (latest.playing) {
        frame = requestAnimationFrame(tick)
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const totalDuration = duration()
  const clampedPlayhead = Math.min(playhead, totalDuration)

  return (
    <section className="preview-column">
      <div className="preview-stage">
        <div
          className="preview-frame"
          style={{
            aspectRatio: `${width} / ${height}`,
            ['--preview-ratio' as string]: width / height,
          }}
        >
          <canvas ref={canvasRef} width={width} height={height} data-testid="preview-canvas" />
        </div>
      </div>
      <div className="transport">
        <button className="btn btn-primary" data-testid="play-pause" onClick={togglePlay}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          className="btn"
          onClick={() => {
            setPlaying(false)
            setPlayhead(0)
          }}
        >
          Stop
        </button>
        <div className="timecode" data-testid="timecode">
          {formatTimecode(playhead)} / {formatTimecode(totalDuration)}
          {playing && playbackRate !== 1 ? (
            <span className="speed-pill" data-testid="playback-rate">
              {playbackRate}×
            </span>
          ) : null}
        </div>
        <input
          type="range"
          min={0}
          max={totalDuration}
          step={0.01}
          value={clampedPlayhead}
          onChange={(event) => {
            setPlaying(false)
            setPlayhead(Number(event.target.value))
          }}
          style={{ flex: 1 }}
          aria-label="Scrub playhead"
          aria-valuetext={formatTimecode(clampedPlayhead)}
        />
        <button className="btn" onClick={toggleMute} data-testid="mute-button">
          {muted ? 'Unmute' : 'Mute'}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(event) => setVolume(Number(event.target.value))}
          aria-label="Volume"
          aria-valuetext={muted ? 'Muted' : `${Math.round(volume * 100)}%`}
          style={{ width: 90 }}
        />
      </div>
    </section>
  )
}
