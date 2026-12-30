import { useEffect, useState } from 'react'
import { mediaRuntime } from '../engine/runtime'
import { emptyMeter, formatLufs, type MeterReading } from '../lib/meters'
import { useProjectStore } from '../store/projectStore'

function barHeight(peak: number): string {
  return `${Math.min(100, Math.max(0, peak * 100))}%`
}

export function AudioMeter() {
  const playing = useProjectStore((state) => state.playing)
  const [reading, setReading] = useState<MeterReading>(emptyMeter)
  const shown = playing ? reading : emptyMeter()

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      setReading(mediaRuntime.readMeter())
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  return (
    <div className="audio-meter" data-testid="audio-meter" aria-label="Master audio levels">
      <div className="audio-meter-bars" aria-hidden="true">
        <span className="audio-meter-bar">
          <span className="audio-meter-fill" style={{ height: barHeight(shown.peakL) }} />
        </span>
        <span className="audio-meter-bar">
          <span className="audio-meter-fill" style={{ height: barHeight(shown.peakR) }} />
        </span>
      </div>
      <span className={`audio-meter-clip ${shown.clipped ? 'on' : ''}`} data-testid="audio-meter-clip">
        CLIP
      </span>
      <span className="audio-meter-lufs">{formatLufs(shown.lufs)}</span>
    </div>
  )
}
