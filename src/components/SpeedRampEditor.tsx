import { presetSpeedCurve, SPEED_RAMP_PRESETS, timelineDurationForClip } from '../lib/speedRamp'
import { useProjectStore } from '../store/projectStore'

export function SpeedRampEditor() {
  const clip = useProjectStore((state) => state.clips.find((item) => item.id === state.selectedClipId) ?? null)
  const setClipSpeedCurve = useProjectStore((state) => state.setClipSpeedCurve)
  if (!clip || (clip.kind !== 'video' && clip.kind !== 'audio')) return null
  const span = Math.max(0.1, clip.trimOut - clip.trimIn)
  const curve = clip.speedCurve ?? [{ sourceTime: 0, speed: clip.speed ?? 1 }, { sourceTime: span, speed: clip.speed ?? 1 }]
  return (
    <section className="group" data-testid="speed-ramp">
      <h3>Speed ramp</h3>
      <div className="field-pair">
        {Object.keys(SPEED_RAMP_PRESETS).map((name) => (
          <button
            key={name}
            type="button"
            className="btn"
            data-testid={`speed-preset-${name.toLowerCase()}`}
            onClick={() => setClipSpeedCurve(clip.id, presetSpeedCurve(name as keyof typeof SPEED_RAMP_PRESETS, span))}
          >
            {name}
          </button>
        ))}
        <button type="button" className="btn btn-quiet" onClick={() => setClipSpeedCurve(clip.id, null)}>Clear ramp</button>
      </div>
      <svg viewBox="0 0 280 80" width="100%" aria-label="Speed curve">
        <rect width="280" height="80" fill="#161616" />
        <polyline
          fill="none"
          stroke="#5eead4"
          strokeWidth="2"
          points={curve.map((point) => `${(point.sourceTime / span) * 280},${80 - (point.speed / 4) * 70}`).join(' ')}
        />
      </svg>
      <p className="hint">Duration {timelineDurationForClip({ ...clip, speedCurve: clip.speedCurve }).toFixed(2)} s</p>
    </section>
  )
}
