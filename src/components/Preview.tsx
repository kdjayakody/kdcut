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

  const stateRef = useRef({ clips, assets, playing, playbackRate, playhead, volume, muted, width, height })
  stateRef.current = { clips, assets, playing, playbackRate, playhead, volume, muted, width, height }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let frame = 0
    let last = performance.now()

    const tick = (now: number) => {
      const current = stateRef.current
      const dt = (now - last) / 1000
      last = now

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
      )
      mediaRuntime.draw(ctx, latest.clips, latest.assets, latest.playhead, latest.width, latest.height)
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <section className="preview-column">
      <div className="preview-stage">
        <div className="preview-frame">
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
          {formatTimecode(playhead)} / {formatTimecode(duration())}
          {playing && playbackRate !== 1 ? (
            <span className="speed-pill" data-testid="playback-rate">
              {playbackRate}×
            </span>
          ) : null}
        </div>
        <input
          type="range"
          min={0}
          max={duration()}
          step={0.01}
          value={Math.min(playhead, duration())}
          onChange={(event) => {
            setPlaying(false)
            setPlayhead(Number(event.target.value))
          }}
          style={{ flex: 1 }}
          aria-label="Scrub playhead"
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
          style={{ width: 90 }}
        />
      </div>
    </section>
  )
}
