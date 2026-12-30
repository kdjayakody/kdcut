import { useId, useRef } from 'react'
import { formatVolumeLabel, MAX_CLIP_VOLUME, snapVolumeDetent } from '../lib/audioMix'
import { CLIP_LABELS } from '../lib/labels'
import { formatClipSeconds } from '../lib/frames'
import { formatDuration } from '../lib/time'
import { selectInspectorClip, useProjectStore } from '../store/projectStore'

import { EFFECT_PRESETS, clampEq, DEFAULT_COMPRESSOR } from '../lib/audioEffects'
import { PROJECT_FRAME_RATES, type ClipKind } from '../types'
import { Icon, type IconName } from './Icon'
import { MediaInfo } from './MediaInfo'
import { Range } from './Range'

const CLIP_KINDS: Record<ClipKind, { name: string; icon: IconName }> = {
  video: { name: 'Video clip', icon: 'video' },
  audio: { name: 'Audio clip', icon: 'audio' },
  image: { name: 'Image clip', icon: 'image' },
  text: { name: 'Text clip', icon: 'text' },
  generated: { name: 'Generated clip', icon: 'video' },
}

interface PercentFieldProps {
  label: string
  value: number
  onChange: (value: number, session?: symbol) => void
}

function VolumeField({ value, onChange }: { value: number; onChange: (value: number, session?: symbol) => void }) {
  const fieldId = useId().replace(/:/g, '')
  const session = useRef<symbol | undefined>(undefined)
  const label = formatVolumeLabel(value)
  return (
    <label className="field" htmlFor={fieldId}>
      <span className="field-row">
        Volume
        <span className="field-value" aria-hidden="true">{label}</span>
      </span>
      <Range
        id={fieldId}
        name="volume"
        min={0}
        max={MAX_CLIP_VOLUME}
        step={0.01}
        value={value}
        aria-label="Volume"
        aria-valuetext={label}
        onPointerDown={() => { session.current ??= Symbol() }}
        onPointerUp={() => { session.current = undefined }}
        onPointerCancel={() => { session.current = undefined }}
        onChange={(event) => onChange(snapVolumeDetent(Number(event.target.value)), session.current)}
      />
    </label>
  )
}

function PercentField({ label, value, onChange }: PercentFieldProps) {
  const percent = `${Math.round(value * 100)}%`
  const fieldId = useId().replace(/:/g, '')
  const session = useRef<symbol | undefined>(undefined)
  const startSession = () => {
    session.current ??= Symbol()
  }
  const endSession = () => {
    session.current = undefined
  }
  return (
    <label className="field" htmlFor={fieldId}>
      <span className="field-row">
        {label}
        <span className="field-value" aria-hidden="true">{percent}</span>
      </span>
      <Range
        id={fieldId}
        name={label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}
        min={0}
        max={1}
        step={0.01}
        value={value}
        aria-label={label}
        aria-valuetext={percent}
        onPointerDown={startSession}
        onPointerUp={endSession}
        onPointerCancel={endSession}
        onFocus={startSession}
        onBlur={endSession}
        onChange={(event) => onChange(Number(event.target.value), session.current)}
      />
    </label>
  )
}

function ProjectSummary() {
  const width = useProjectStore((state) => state.width)
  const height = useProjectStore((state) => state.height)
  const clips = useProjectStore((state) => state.clips)
  const frameRate = useProjectStore((state) => state.frameRate)
  const duration = clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0)
  return (
    <>
      <p className="hint">Select a clip or marker on the timeline to edit it.</p>
      <dl className="summary">
        <dt>Canvas</dt>
        <dd>{width}×{height}</dd>
        <dt>Length</dt>
        <dd>{formatDuration(duration)}</dd>
        <dt>Clips</dt>
        <dd>{clips.length}</dd>
        <dt>Frame rate</dt>
        <dd>{frameRate} fps</dd>
      </dl>
    </>
  )
}

function TrackEffects() {
  const tracks = useProjectStore((state) => state.tracks)
  const selectedTrackId = useProjectStore((state) => state.selectedTrackId)
  const setTrackEffects = useProjectStore((state) => state.setTrackEffects)
  const track = tracks.find((item) => item.id === selectedTrackId) ?? tracks.find((item) => item.kind !== 'text')
  if (!track || track.kind === 'text') return null
  return (
    <section className="group">
      <h3>{track.name} effects</h3>
      <label className="field" htmlFor="track-eq-preset">
        Track preset
        <select
          id="track-eq-preset"
          name="track-eq-preset"
          data-testid="track-eq-preset"
          defaultValue=""
          onChange={(event) => {
            const preset = EFFECT_PRESETS[event.target.value as keyof typeof EFFECT_PRESETS]
            if (!preset) return
            setTrackEffects(track.id, { eq: { ...preset.eq }, compressor: { ...preset.compressor } })
          }}
        >
          <option value="">Custom</option>
          <option value="voice">Voice clarity</option>
          <option value="podcast">Podcast</option>
        </select>
      </label>
    </section>
  )
}

export function Inspector({ onClose, onShowUndoHistory }: { onClose?: () => void; onShowUndoHistory?: () => void } = {}) {
  const projectFrameRate = useProjectStore((state) => state.frameRate)
  const setFrameRate = useProjectStore((state) => state.setFrameRate)
  const labelSession = useRef<symbol | undefined>(undefined)
  const clipSession = useRef<symbol | undefined>(undefined)
  const startClipSession = () => {
    clipSession.current ??= Symbol()
  }
  const endClipSession = () => {
    clipSession.current = undefined
  }
  const editClip = (id: string, patch: Parameters<typeof updateClip>[1]) => {
    updateClip(id, patch, clipSession.current)
  }
  const clip = useProjectStore(selectInspectorClip)
  const markers = useProjectStore((state) => state.markers)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const updateClip = useProjectStore((state) => state.updateClip)
  const setClipLabelColor = useProjectStore((state) => state.setClipLabelColor)
  const updateMarker = useProjectStore((state) => state.updateMarker)
  const deleteMarker = useProjectStore((state) => state.deleteMarker)
  const marker = markers.find((item) => item.id === selectedMarkerId)
  const assets = useProjectStore((state) => state.assets)
  const asset = clip?.assetId ? assets.find((item) => item.id === clip.assetId) : undefined

  return (
    <aside className="panel inspector">
      <div className="panel-title">
        <h2>Properties</h2>
        {onShowUndoHistory ? (
          <button type="button" className="btn btn-quiet" data-testid="undo-history-sheet" onClick={onShowUndoHistory}>
            Edits
          </button>
        ) : null}
        {onClose ? (
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Close properties" onClick={onClose}>
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      <div className="inspector-body">
        {onShowUndoHistory ? (
          <label className="field" htmlFor="project-fps-sheet">
            Project frame rate
            <select
              id="project-fps-sheet"
              name="project-fps-sheet"
              data-testid="project-fps-sheet"
              value={String(projectFrameRate)}
              onChange={(event) => setFrameRate(Number(event.target.value))}
            >
              {PROJECT_FRAME_RATES.map((rate) => (
                <option key={rate} value={rate}>{rate} fps</option>
              ))}
            </select>
          </label>
        ) : null}
        {!clip && marker ? (
          <>
            <div className="selection-head">
              <Icon name="marker" />
              <div>
                <div className="selection-name">{marker.label || 'Marker'}</div>
                <div className="asset-meta">Timeline marker</div>
              </div>
            </div>
            <label className="field" htmlFor="marker-label">
              Label
              <input
                type="text"
                id="marker-label"
                name="marker-label"
                data-testid="marker-label-input"
                key={marker.id}
                onFocus={() => { labelSession.current = Symbol() }}
                onBlur={() => { labelSession.current = undefined }}
                value={marker.label}
                onChange={(event) => updateMarker(marker.id, { label: event.target.value }, labelSession.current)}
              />
            </label>
            <label className="field" htmlFor="marker-time">
              Time (seconds)
              <input
                type="number"
                id="marker-time"
                name="marker-time"
                min={0}
                step={0.01}
                data-testid="marker-time-input"
                value={Number(marker.time.toFixed(2))}
                onChange={(event) => updateMarker(marker.id, { time: Number(event.target.value) })}
              />
            </label>
            <label className="field" htmlFor="marker-color">
              Color
              <input
                type="color"
                data-testid="marker-color-input"
                id="marker-color"
                name="marker-color"
                value={marker.color}
                onChange={(event) => updateMarker(marker.id, { color: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="btn"
              data-testid="delete-marker"
              onClick={() => deleteMarker(marker.id)}
            >
              <Icon name="trash" />
              Delete marker
            </button>
          </>
        ) : !clip ? (
          <>
          <ProjectSummary />
          <TrackEffects />
          </>
        ) : (
          <>
            <div className="selection-head">
              <Icon name={CLIP_KINDS[clip.kind].icon} />
              <div>
                <div className="selection-name" title={clip.name}>{clip.name}</div>
                <div className="asset-meta">{CLIP_KINDS[clip.kind].name}</div>
              </div>
            </div>
            {asset ? <MediaInfo key={asset.id} asset={asset} /> : null}
            {clip.kind === 'text' ? (
              <section className="group">
                <label className="field" htmlFor="text-content">
                  Text
                  <textarea
                  id="text-content"
                  name="text-content"
                    data-testid="text-content"
                    rows={3}
                    value={clip.text ?? ''}
                    onFocus={startClipSession}
                    onBlur={endClipSession}
                    onChange={(event) => {
                      const value = event.target.value
                      const firstLine = value.trim().split('\n')[0]
                      editClip(clip.id, {
                        text: value,
                        name: firstLine || 'Text overlay',
                      })
                    }}
                  />
                </label>
                <div className="field-pair">
                  <label className="field" htmlFor="font-size">
                    Font size
                    <input
                      type="number"
                      id="font-size"
                      name="font-size"
                      min={12}
                      max={160}
                      value={clip.fontSize ?? 48}
                      onFocus={startClipSession}
                      onBlur={endClipSession}
                      onChange={(event) => editClip(clip.id, { fontSize: Number(event.target.value) })}
                    />
                  </label>
                  <label className="field" htmlFor="text-color">
                    Color
                    <input
                      type="color"
                      id="text-color"
                      name="text-color"
                      value={clip.color ?? '#ffffff'}
                      onFocus={startClipSession}
                      onBlur={endClipSession}
                      onChange={(event) => editClip(clip.id, { color: event.target.value })}
                    />
                  </label>
                </div>
                <PercentField label="Position X" value={clip.x ?? 0.5} onChange={(x, session) => updateClip(clip.id, { x }, session)} />
                <PercentField label="Position Y" value={clip.y ?? 0.82} onChange={(y, session) => updateClip(clip.id, { y }, session)} />
              </section>
            ) : null}
            <section className="group">
              <h3>Timing</h3>
              <div className="field-pair">
                <label className="field" htmlFor="clip-start">
                  Start (seconds)
                  <input
                    type="number"
                    id="clip-start"
                    name="clip-start"
                    min={0}
                    step={1 / projectFrameRate}
                    value={formatClipSeconds(clip.start, projectFrameRate)}
                    onFocus={startClipSession}
                    onBlur={endClipSession}
                    onChange={(event) => editClip(clip.id, { start: Number(event.target.value) })}
                  />
                </label>
                {clip.kind === 'text' ? (
                  <label className="field" htmlFor="clip-duration">
                    Duration (seconds)
                    <input
                      type="number"
                      id="clip-duration"
                      name="clip-duration"
                      min={0.1}
                      step={1 / projectFrameRate}
                      value={formatClipSeconds(clip.duration, projectFrameRate)}
                      onFocus={startClipSession}
                      onBlur={endClipSession}
                      onChange={(event) => editClip(clip.id, { duration: Number(event.target.value) })}
                    />
                  </label>
                ) : null}
              </div>
              <div className="field-pair">
                <label className="field" htmlFor="trim-in">
                  Trim in
                  <input
                    type="number"
                    id="trim-in"
                    name="trim-in"
                    min={0}
                    step={1 / projectFrameRate}
                    value={formatClipSeconds(clip.trimIn, projectFrameRate)}
                    onFocus={startClipSession}
                    onBlur={endClipSession}
                    onChange={(event) => editClip(clip.id, { trimIn: Number(event.target.value) })}
                  />
                </label>
                <label className="field" htmlFor="trim-out">
                  Trim out
                  <input
                    type="number"
                    id="trim-out"
                    name="trim-out"
                    min={0}
                    step={1 / projectFrameRate}
                    value={formatClipSeconds(clip.trimOut, projectFrameRate)}
                    onFocus={startClipSession}
                    onBlur={endClipSession}
                    onChange={(event) => editClip(clip.id, { trimOut: Number(event.target.value) })}
                  />
                </label>
              </div>
            </section>
            {clip.kind !== 'text' && clip.kind !== 'image' ? (
              <section className="group">
                <h3>Sound</h3>
                <VolumeField value={clip.volume} onChange={(volume, session) => updateClip(clip.id, { volume }, session)} />
                <label className="field" htmlFor="clip-eq-preset">
                  EQ and compressor
                  <select
                    id="clip-eq-preset"
                    name="clip-eq-preset"
                    data-testid="clip-eq-preset"
                    defaultValue=""
                    onChange={(event) => {
                      const preset = EFFECT_PRESETS[event.target.value as keyof typeof EFFECT_PRESETS]
                      if (!preset) return
                      updateClip(clip.id, { eq: { ...preset.eq }, compressor: { ...preset.compressor } })
                    }}
                  >
                    <option value="">Custom</option>
                    <option value="voice">Voice clarity</option>
                    <option value="podcast">Podcast</option>
                  </select>
                </label>
                <label className="field" htmlFor="clip-eq-low">
                  Low EQ (dB)
                  <input id="clip-eq-low" name="clip-eq-low" type="number" min={-12} max={12} step={0.5} value={clampEq(clip.eq).low} onChange={(event) => updateClip(clip.id, { eq: { ...clampEq(clip.eq), low: Number(event.target.value) } })} />
                </label>
                <label className="field" htmlFor="clip-eq-mid">
                  Mid EQ (dB)
                  <input id="clip-eq-mid" name="clip-eq-mid" type="number" min={-12} max={12} step={0.5} value={clampEq(clip.eq).mid} onChange={(event) => updateClip(clip.id, { eq: { ...clampEq(clip.eq), mid: Number(event.target.value) } })} />
                </label>
                <label className="field" htmlFor="clip-eq-high">
                  High EQ (dB)
                  <input id="clip-eq-high" name="clip-eq-high" type="number" min={-12} max={12} step={0.5} value={clampEq(clip.eq).high} onChange={(event) => updateClip(clip.id, { eq: { ...clampEq(clip.eq), high: Number(event.target.value) } })} />
                </label>
                <label className="field" htmlFor="clip-comp">
                  <input
                    id="clip-comp"
                    name="clip-comp"
                    type="checkbox"
                    data-testid="clip-compressor"
                    checked={Boolean(clip.compressor?.enabled)}
                    onChange={(event) => updateClip(clip.id, { compressor: { ...(clip.compressor ?? DEFAULT_COMPRESSOR), enabled: event.target.checked } })}
                  />
                  Compressor
                </label>
                {asset?.channelCount === 1 ? (
                  <p className="hint">This source is mono, so channel mapping is not needed.</p>
                ) : (
                  <label className="field" htmlFor="clip-channels">
                    Channels
                    <select
                      id="clip-channels"
                      name="clip-channels"
                      data-testid="clip-channels"
                      value={clip.channels ?? 'stereo'}
                      onChange={(event) => updateClip(clip.id, { channels: event.target.value as typeof clip.channels })}
                    >
                      <option value="stereo">Stereo</option>
                      <option value="mono">Mono mix (L+R)</option>
                      <option value="left">Left only</option>
                      <option value="right">Right only</option>
                      <option value="swap">Swap L/R</option>
                    </select>
                  </label>
                )}
              </section>
            ) : null}
            {clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' ? (
              <section className="group">
                <h3>Transform</h3>
                <PercentField label="Position X" value={clip.x ?? 0.5} onChange={(x, session) => updateClip(clip.id, { x }, session)} />
                <PercentField label="Position Y" value={clip.y ?? 0.5} onChange={(y, session) => updateClip(clip.id, { y }, session)} />
                <label className="field" htmlFor="clip-scale">
                  Scale
                  <input id="clip-scale" name="clip-scale" type="number" min={0.05} max={8} step={0.05} value={clip.scale ?? 1} onChange={(event) => updateClip(clip.id, { scale: Number(event.target.value) })} />
                </label>
                <label className="field" htmlFor="clip-rotation">
                  Rotation
                  <input id="clip-rotation" name="clip-rotation" type="number" step={1} value={clip.rotation ?? 0} onChange={(event) => updateClip(clip.id, { rotation: Number(event.target.value) })} />
                </label>
                <label className="field" htmlFor="clip-fit">
                  Fit
                  <select id="clip-fit" name="clip-fit" value={clip.fit ?? 'fit'} onChange={(event) => updateClip(clip.id, { fit: event.target.value as 'fit' | 'fill' })}>
                    <option value="fit">Fit</option>
                    <option value="fill">Fill</option>
                  </select>
                </label>
                <PercentField
                  label="Crop left"
                  value={clip.crop?.x ?? 0}
                  onChange={(x, session) => {
                    const crop = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 }
                    updateClip(clip.id, { crop: { ...crop, x, w: Math.min(crop.w, 1 - x) } }, session)
                  }}
                />
                <PercentField
                  label="Crop top"
                  value={clip.crop?.y ?? 0}
                  onChange={(y, session) => {
                    const crop = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 }
                    updateClip(clip.id, { crop: { ...crop, y, h: Math.min(crop.h, 1 - y) } }, session)
                  }}
                />
                <PercentField
                  label="Crop width"
                  value={clip.crop?.w ?? 1}
                  onChange={(w, session) => {
                    const crop = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 }
                    updateClip(clip.id, { crop: { ...crop, w: Math.max(0.01, Math.min(w, 1 - crop.x)) } }, session)
                  }}
                />
                <PercentField
                  label="Crop height"
                  value={clip.crop?.h ?? 1}
                  onChange={(h, session) => {
                    const crop = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 }
                    updateClip(clip.id, { crop: { ...crop, h: Math.max(0.01, Math.min(h, 1 - crop.y)) } }, session)
                  }}
                />
                <button type="button" className="btn" data-testid="reset-transform" onClick={() => updateClip(clip.id, { scale: 1, rotation: 0, x: 0.5, y: 0.5, crop: { x: 0, y: 0, w: 1, h: 1 }, fit: 'fit' })}>Reset crop and transform</button>
              </section>
            ) : null}
            {clip.kind === 'video' || clip.kind === 'audio' ? (
              <section className="group">
                <h3>Speed</h3>
                <label className="field" htmlFor="clip-speed">
                  Clip speed
                  <select
                    id="clip-speed"
                    name="clip-speed"
                    data-testid="clip-speed"
                    value={String(clip.speed ?? 1)}
                    onChange={(event) => updateClip(clip.id, { speed: Number(event.target.value) })}
                  >
                    {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((speed) => (
                      <option key={speed} value={speed}>{speed}×</option>
                    ))}
                  </select>
                </label>
                <label className="field" htmlFor="preserve-pitch">
                  <input
                    id="preserve-pitch"
                    name="preserve-pitch"
                    type="checkbox"
                    data-testid="preserve-pitch"
                    checked={clip.preservePitch !== false}
                    onChange={(event) => updateClip(clip.id, { preservePitch: event.target.checked })}
                  />
                  Preserve pitch
                </label>
                {clip.kind === 'video' ? (
                  <>
                    <button type="button" className="btn" data-testid="detach-audio" onClick={() => useProjectStore.getState().detachAudio(clip.id)}>Detach audio</button>
                    <button type="button" className="btn" data-testid="restore-audio" onClick={() => useProjectStore.getState().restoreAudio(clip.id)}>Restore audio</button>
                    <button type="button" className="btn" data-testid="reverse-clip" onClick={() => useProjectStore.getState().reverseSelected()}>{clip.reversed ? 'Play forward' : 'Reverse clip'}</button>
                  </>
                ) : (
                  <button type="button" className="btn" data-testid="reverse-clip" onClick={() => useProjectStore.getState().reverseSelected()}>{clip.reversed ? 'Play forward' : 'Reverse clip'}</button>
                )}
              </section>
            ) : null}
            {clip.kind !== 'audio' ? (
              <section className="group">
                <h3>Appearance</h3>
                <PercentField label="Opacity" value={clip.opacity} onChange={(opacity, session) => updateClip(clip.id, { opacity }, session)} />
                <div className="field-pair">
                  <label className="field" htmlFor="fade-in">
                    Fade in (seconds)
                    <input
                      type="number"
                      id="fade-in"
                      name="fade-in"
                      min={0}
                      max={Number(clip.duration.toFixed(2))}
                      step={0.05}
                      data-testid="fade-in-input"
                      value={Number((clip.fadeIn ?? 0).toFixed(2))}
                      onFocus={startClipSession}
                      onBlur={endClipSession}
                      onChange={(event) => {
                        const raw = event.target.value
                        editClip(clip.id, { fadeIn: raw === '' ? 0 : Number(raw) })
                      }}
                    />
                  </label>
                  <label className="field" htmlFor="fade-out">
                    Fade out (seconds)
                    <input
                      type="number"
                      id="fade-out"
                      name="fade-out"
                      min={0}
                      max={Number(clip.duration.toFixed(2))}
                      step={0.05}
                      data-testid="fade-out-input"
                      value={Number((clip.fadeOut ?? 0).toFixed(2))}
                      onFocus={startClipSession}
                      onBlur={endClipSession}
                      onChange={(event) => {
                        const raw = event.target.value
                        editClip(clip.id, { fadeOut: raw === '' ? 0 : Number(raw) })
                      }}
                    />
                  </label>
                </div>
              </section>
            ) : null}
            <section className="group">
              <div className="field">
                Timeline color
                <div className="swatches" data-testid="clip-label-colors">
                  {CLIP_LABELS.map((label) => (
                    <button
                      key={label.id}
                      type="button"
                      title={label.name}
                      aria-label={`Label ${label.name}`}
                      aria-pressed={clip.labelColor === label.hex}
                      data-testid={`clip-label-${label.id}`}
                      onClick={() => setClipLabelColor(label.hex)}
                      className="swatch"
                      style={{ background: label.hex }}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() => setClipLabelColor(null)}
                    aria-pressed={clip.labelColor === undefined}
                    data-testid="clip-label-none"
                    className="swatch-none"
                  >
                    None
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  )
}
