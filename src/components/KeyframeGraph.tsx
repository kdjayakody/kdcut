import { useMemo, useRef, useState } from 'react'
import { KEYFRAME_PROPS, evaluateKeyframes, setKeyframe, type KeyframeEasing, type KeyframeProp } from '../lib/keyframes'
import { useProjectStore } from '../store/projectStore'

const PRESETS: KeyframeEasing[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']

export function KeyframeGraph() {
  const clip = useProjectStore((state) => state.clips.find((item) => item.id === state.selectedClipId) ?? null)
  const setClipKeyframes = useProjectStore((state) => state.setClipKeyframes)
  const [prop, setProp] = useState<KeyframeProp>('opacity')
  const drag = useRef<{ index: number; kind: 'point' | 'handle' } | null>(null)
  const frames = useMemo(() => clip?.keyframes?.[prop] ?? [], [clip, prop])
  const width = 280
  const height = 120
  const points = useMemo(() => frames.map((frame) => ({
    x: clip ? (frame.time / Math.max(clip.duration, 0.001)) * width : 0,
    y: height - frame.value / Math.max(1, Math.abs(frame.value) + 1) * (height - 16) - 8,
    frame,
  })), [clip, frames])

  if (!clip) return null
  return (
    <section className="group" data-testid="keyframe-graph">
      <h3>Keyframe graph</h3>
      <label className="field" htmlFor="graph-prop">
        Property
        <select id="graph-prop" name="graph-prop" value={prop} onChange={(event) => setProp(event.target.value as KeyframeProp)}>
          {KEYFRAME_PROPS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${prop} keyframe graph`}
        onPointerMove={(event) => {
          if (!drag.current || !clip) return
          const rect = event.currentTarget.getBoundingClientRect()
          const x = ((event.clientX - rect.left) / rect.width) * width
          const y = ((event.clientY - rect.top) / rect.height) * height
          const time = Math.max(0, Math.min(clip.duration, (x / width) * clip.duration))
          const value = Math.max(0, (1 - y / height) * 1)
          const current = frames[drag.current.index]
          if (!current) return
          if (drag.current.kind === 'point') {
            const next = frames.filter((_, index) => index !== drag.current!.index)
            setClipKeyframes(clip.id, setKeyframe({ ...clip.keyframes, [prop]: next }, prop, time, value, current.easing, clip.duration))
          } else {
            const next = frames.map((frame, index) => index === drag.current!.index
              ? { ...frame, easing: 'bezier' as const, bezier: { x1: 0.25, y1: Math.max(0, 1 - y / height), x2: 0.75, y2: Math.max(0, 1 - y / height) } }
              : frame)
            setClipKeyframes(clip.id, { ...clip.keyframes, [prop]: next })
          }
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      >
        <rect width={width} height={height} fill="#161616" />
        <polyline
          fill="none"
          stroke="#8ecbff"
          strokeWidth="2"
          points={Array.from({ length: 40 }, (_, index) => {
            const time = (index / 39) * clip.duration
            const value = evaluateKeyframes(frames, time, 0)
            return `${(time / clip.duration) * width},${height - value * (height - 16) - 8}`
          }).join(' ')}
        />
        {points.map((point, index) => (
          <circle
            key={`${point.frame.time}-${index}`}
            cx={point.x}
            cy={point.y}
            r="5"
            fill="#ff6b4a"
            onPointerDown={() => {
              drag.current = { index, kind: 'point' }
            }}
          />
        ))}
      </svg>
      <div className="field-pair">
        {PRESETS.map((easing) => (
          <button
            key={easing}
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              const next = frames.map((frame) => ({ ...frame, easing }))
              setClipKeyframes(clip.id, { ...clip.keyframes, [prop]: next })
            }}
          >
            {easing}
          </button>
        ))}
      </div>
    </section>
  )
}
