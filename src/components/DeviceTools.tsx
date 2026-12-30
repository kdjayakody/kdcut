import { useState } from 'react'
import {
  autoReframeSelected,
  cancelDeviceWork,
  createMulticamFromSelection,
  detectClipBeats,
  enhanceSelectedClip,
  isolateClipVocals,
  stabilizeSelectedClip,
  trackSelectedRegion,
} from '../lib/deviceActions'
import { upscaleEstimate } from '../lib/upscale'
import { useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'

export function DeviceTools({ clip }: { clip: TimelineClip }) {
  const updateClip = useProjectStore((state) => state.updateClip)
  const busy = useProjectStore((state) => Boolean(state.busyLabel))
  const assets = useProjectStore((state) => state.assets)
  const [beatMode, setBeatMode] = useState<'beat' | 'bar' | 'onset'>('beat')
  const [reframeSpeed, setReframeSpeed] = useState(0.35)
  const [stabilizeStrength, setStabilizeStrength] = useState(clip.stabilize?.strength ?? 0.7)
  const asset = clip.assetId ? assets.find((item) => item.id === clip.assetId) : undefined
  const estimate = asset?.width && asset.height
    ? upscaleEstimate(asset.width, asset.height, 2, Math.max(1, Math.round(clip.duration * 30)))
    : null

  return (
    <section className="group" data-testid="device-tools">
      <h3>On-device tools</h3>
      <p className="hint">These tools run locally with classical audio and vision methods. Nothing is uploaded.</p>
      {(clip.kind === 'audio' || clip.kind === 'video') ? (
        <div className="field-pair">
          <button type="button" className="btn" data-testid="isolate-voice" disabled={busy} onClick={() => void isolateClipVocals('voice')}>Isolate voice</button>
          <button type="button" className="btn" data-testid="remove-voice" disabled={busy} onClick={() => void isolateClipVocals('music')}>Remove voice</button>
        </div>
      ) : null}
      {(clip.kind === 'audio' || clip.kind === 'video') ? (
        <>
          <label className="field" htmlFor="beat-mode">
            Beat markers
            <select id="beat-mode" name="beat-mode" data-testid="beat-mode" value={beatMode} onChange={(event) => setBeatMode(event.target.value as typeof beatMode)}>
              <option value="beat">Every beat</option>
              <option value="bar">Every bar</option>
              <option value="onset">Strong onsets</option>
            </select>
          </label>
          <button type="button" className="btn" data-testid="detect-beats" disabled={busy} onClick={() => void detectClipBeats(beatMode)}>Detect beats</button>
        </>
      ) : null}
      {(clip.kind === 'video' || clip.kind === 'image') ? (
        <>
          <label className="field" htmlFor="enhance-scale">
            Enhance
            <select
              id="enhance-scale"
              name="enhance-scale"
              data-testid="enhance-scale"
              value={String(clip.enhanceScale ?? 1)}
              onChange={(event) => {
                const scale = Number(event.target.value)
                if (scale === 2 || scale === 4) void enhanceSelectedClip(scale)
                else updateClip(clip.id, { enhanceScale: 1 })
              }}
            >
              <option value="1">Off</option>
              <option value="2">2×</option>
              <option value="4">4×</option>
            </select>
          </label>
          {estimate ? <p className="hint">2× preview work is about {estimate.seconds.toFixed(1)} s for this clip. Frames are upscaled while drawing, so no extra media is stored.</p> : null}
          {typeof navigator !== 'undefined' && !('gpu' in navigator) ? (
            <p className="hint">WebGPU is not available. Enhancement uses a slower local fallback.</p>
          ) : null}
        </>
      ) : null}
      {(clip.kind === 'video' || clip.kind === 'image') ? (
        <>
          <label className="field" htmlFor="reframe-speed">
            Reframe tracking speed
            <input id="reframe-speed" name="reframe-speed" data-testid="reframe-speed" type="range" min={0.1} max={0.8} step={0.05} value={reframeSpeed} onChange={(event) => setReframeSpeed(Number(event.target.value))} />
          </label>
          <div className="field-pair">
            <button type="button" className="btn" data-testid="reframe-vertical" disabled={busy} onClick={() => void autoReframeSelected('9:16', reframeSpeed)}>Reframe 9:16</button>
            <button type="button" className="btn" data-testid="reframe-square" disabled={busy} onClick={() => void autoReframeSelected('1:1', reframeSpeed)}>Reframe 1:1</button>
          </div>
        </>
      ) : null}
      {clip.kind === 'video' ? (
        <>
          <button
            type="button"
            className="btn"
            data-testid="track-motion"
            disabled={busy}
            onClick={() => void trackSelectedRegion({ x: 40, y: 30, w: 36, h: 36 })}
          >
            Track centre region
          </button>
          <label className="field" htmlFor="stabilize-strength">
            Stabilize strength
            <input
              id="stabilize-strength"
              name="stabilize-strength"
              data-testid="stabilize-strength"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={stabilizeStrength}
              onChange={(event) => setStabilizeStrength(Number(event.target.value))}
            />
          </label>
          <button type="button" className="btn" data-testid="stabilize-clip" disabled={busy} onClick={() => void stabilizeSelectedClip(stabilizeStrength)}>Stabilize</button>
          {clip.stabilize?.enabled ? (
            <>
              <p className="hint">Crop {Math.round((clip.stabilize.crop ?? 0) * 100)}%</p>
              <button type="button" className="btn" data-testid="stabilize-off" onClick={() => updateClip(clip.id, { stabilize: { ...clip.stabilize!, enabled: false } })}>Turn stabilize off</button>
            </>
          ) : null}
          <label className="field" htmlFor="slow-mo-mode">
            Slow motion
            <select
              id="slow-mo-mode"
              name="slow-mo-mode"
              data-testid="slow-mo-mode"
              value={clip.slowMoMode ?? 'sample'}
              onChange={(event) => updateClip(clip.id, { slowMoMode: event.target.value as 'sample' | 'blend' | 'flow' })}
            >
              <option value="sample">Frame sampling</option>
              <option value="blend">Frame blending</option>
              <option value="flow">Optical flow</option>
            </select>
          </label>
        </>
      ) : null}
      <button type="button" className="btn" data-testid="create-multicam" disabled={busy} onClick={() => void createMulticamFromSelection()}>Create multicam group</button>
      {busy ? <button type="button" className="btn" data-testid="cancel-device-work" onClick={() => cancelDeviceWork()}>Cancel</button> : null}
    </section>
  )
}
