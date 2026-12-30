import { useId, useRef } from 'react'
import { formatVolumeLabel, MAX_CLIP_VOLUME, snapVolumeDetent } from '../lib/audioMix'
import { CLIP_LABELS } from '../lib/labels'
import { formatClipSeconds } from '../lib/frames'
import { formatDuration } from '../lib/time'
import { selectInspectorClip, useProjectStore } from '../store/projectStore'

import { EFFECT_PRESETS, clampEq, DEFAULT_COMPRESSOR } from '../lib/audioEffects'
import { KEYFRAME_EASINGS, KEYFRAME_PROPS, evaluateClipProp, removeKeyframe, setKeyframe, type KeyframeEasing, type KeyframeProp } from '../lib/keyframes'
import { TRANSITION_TYPES } from '../lib/transitions'
import { VOICE_PRESET_SETTINGS, VOICE_PRESETS, clampVoice } from '../lib/audioDsp'
import { measureClipLoudness } from '../lib/mixTimelineAudio'
import { BUNDLED_FONTS, loadLocalFonts } from '../lib/fonts'
import { COMBO_PRESETS, IN_PRESETS, OUT_PRESETS } from '../lib/clipAnim'
import { PROJECT_FRAME_RATES, type ClipKind } from '../types'
import { Icon, type IconName } from './Icon'
import { DeviceTools } from './DeviceTools'
import { TranscriptPanel } from './TranscriptPanel'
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

function ClipTools({ clip }: { clip: NonNullable<ReturnType<typeof selectInspectorClip>> }) {
  const playhead = useProjectStore((state) => state.playhead)
  const assets = useProjectStore((state) => state.assets)
  const tracks = useProjectStore((state) => state.tracks)
  const transitions = useProjectStore((state) => state.transitions)
  const updateClip = useProjectStore((state) => state.updateClip)
  const setClipKeyframes = useProjectStore((state) => state.setClipKeyframes)
  const addTransition = useProjectStore((state) => state.addTransition)
  const updateTransition = useProjectStore((state) => state.updateTransition)
  const deleteTransition = useProjectStore((state) => state.deleteTransition)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)
  const transition = transitions.find((item) => item.leftClipId === clip.id)
  const voice = clampVoice(clip.voice)
  const localTime = Math.max(0, Math.min(clip.duration, playhead - clip.start))
  return (
    <>
      <section className="group">
        <h3>Keyframes</h3>
        {KEYFRAME_PROPS.filter((prop) => prop !== 'volume' || (clip.kind !== 'text' && clip.kind !== 'image')).map((prop) => (
          <div key={prop} className="field-pair">
            <button
              type="button"
              className="btn"
              data-testid={`keyframe-${prop}`}
              aria-label={`Add ${prop} keyframe`}
              title={`Add ${prop} keyframe`}
              onClick={() => {
                const time = Math.max(0, Math.min(clip.duration, playhead - clip.start))
                const value = evaluateClipProp(clip, prop, playhead)
                setClipKeyframes(clip.id, setKeyframe(clip.keyframes, prop, time, value, 'linear', clip.duration))
              }}
            >
              Add {prop}
            </button>
            <select
              aria-label={`${prop} easing`}
              value={clip.keyframes?.[prop]?.[0]?.easing ?? 'linear'}
              onChange={(event) => {
                const easing = event.target.value as KeyframeEasing
                const frames = (clip.keyframes?.[prop] ?? []).map((frame) => ({ ...frame, easing }))
                setClipKeyframes(clip.id, { ...clip.keyframes, [prop]: frames })
              }}
            >
              {KEYFRAME_EASINGS.map((easing) => <option key={easing} value={easing}>{easing}</option>)}
            </select>
            <button
              type="button"
              className="btn btn-quiet"
              data-testid={`keyframe-remove-${prop}`}
              aria-label={`Remove ${prop} keyframe at playhead`}
              title={`Remove ${prop} keyframe at playhead`}
              disabled={!clip.keyframes?.[prop]?.some((frame) => Math.abs(frame.time - localTime) < 1e-3)}
              onClick={() => setClipKeyframes(clip.id, removeKeyframe(clip.keyframes, prop, localTime, clip.duration) ?? null)}
            >
              Remove
            </button>
          </div>
        ))}
      </section>
      {clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' ? (
        <section className="group">
          <h3>Video denoise</h3>
          <label className="field" htmlFor="denoise-luma">
            Luma
            <input id="denoise-luma" name="denoise-luma" data-testid="denoise-luma" type="range" min={0} max={1} step={0.01} value={clip.denoiseLuma ?? 0} onChange={(event) => updateClip(clip.id, { denoiseLuma: Number(event.target.value) })} />
          </label>
          <label className="field" htmlFor="denoise-chroma">
            Chroma
            <input id="denoise-chroma" name="denoise-chroma" data-testid="denoise-chroma" type="range" min={0} max={1} step={0.01} value={clip.denoiseChroma ?? 0} onChange={(event) => updateClip(clip.id, { denoiseChroma: Number(event.target.value) })} />
          </label>
        </section>
      ) : null}
      {clip.kind === 'video' || clip.kind === 'audio' ? (
        <section className="group">
          <h3>Voice and cleanup</h3>
          <label className="field" htmlFor="voice-preset">
            Voice preset
            <select
              id="voice-preset"
              name="voice-preset"
              data-testid="voice-preset"
              value={voice.preset ?? ''}
              onChange={(event) => {
                const preset = event.target.value as typeof VOICE_PRESETS[number] | ''
                updateClip(clip.id, { voice: preset ? { ...VOICE_PRESET_SETTINGS[preset] } : { ...voice, enabled: false } })
              }}
            >
              <option value="">None</option>
              {VOICE_PRESETS.map((preset) => <option key={preset} value={preset}>{preset}</option>)}
            </select>
          </label>
          <label className="field" htmlFor="voice-pitch">
            Pitch (semitones)
            <input id="voice-pitch" name="voice-pitch" data-testid="voice-pitch" type="range" min={-12} max={12} step={1} value={voice.pitch} onChange={(event) => updateClip(clip.id, { voice: { ...voice, enabled: true, pitch: Number(event.target.value) } })} />
          </label>
          <label className="field" htmlFor="audio-denoise">
            Audio noise reduction
            <input id="audio-denoise" name="audio-denoise" data-testid="audio-denoise" type="range" min={0} max={1} step={0.01} value={clip.audioDenoise ?? 0} onChange={(event) => updateClip(clip.id, { audioDenoise: Number(event.target.value) })} />
          </label>
          <button
            type="button"
            className="btn"
            data-testid="normalize-clip"
            onClick={() => {
              void measureClipLoudness(clip, assets, tracks).then((result) => {
                updateClip(clip.id, { normalizeGain: result.gain })
                setStatusMessage(`Measured ${result.measured.toFixed(1)} LUFS, target ${result.target} LUFS`)
              })
            }}
          >
            Normalize to −14 LUFS
          </button>
        </section>
      ) : null}
      <section className="group">
        <h3>Transition</h3>
        <label className="field" htmlFor="transition-type">
          Type
          <select
            id="transition-type"
            name="transition-type"
            data-testid="transition-type"
            value={transition?.type ?? ''}
            onChange={(event) => {
              const type = event.target.value as typeof TRANSITION_TYPES[number] | ''
              if (!type) {
                if (transition) deleteTransition(transition.id)
                return
              }
              if (transition) updateTransition(transition.id, { type })
              else addTransition(clip.id, type)
            }}
          >
            <option value="">None</option>
            {TRANSITION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </label>
        {transition ? (
          <label className="field" htmlFor="transition-duration">
            Duration (seconds)
            <input id="transition-duration" name="transition-duration" data-testid="transition-duration" type="number" min={0.05} max={4} step={0.05} value={transition.duration} onChange={(event) => updateTransition(transition.id, { duration: Number(event.target.value) })} />
          </label>
        ) : null}
      </section>
    </>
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
      <label className="field" htmlFor="track-gain">
        Track gain
        <input id="track-gain" name="track-gain" data-testid="track-gain" type="range" min={0} max={2} step={0.01} value={track.gain ?? 1} onChange={(event) => setTrackEffects(track.id, { gain: Number(event.target.value) })} />
      </label>
      <label className="field" htmlFor="track-pan">
        Track pan
        <input id="track-pan" name="track-pan" data-testid="track-pan" type="range" min={-1} max={1} step={0.01} value={track.pan ?? 0} onChange={(event) => setTrackEffects(track.id, { pan: Number(event.target.value) })} />
      </label>
      <label className="field" htmlFor="track-role">
        Track role
        <select id="track-role" name="track-role" data-testid="track-role" value={track.role ?? ''} onChange={(event) => setTrackEffects(track.id, { role: event.target.value === 'voice' || event.target.value === 'music' ? event.target.value : undefined, duck: event.target.value === 'music' })}>
          <option value="">None</option>
          <option value="voice">Voice</option>
          <option value="music">Music</option>
        </select>
      </label>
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
  const playhead = useProjectStore((state) => state.playhead)
  const setClipKeyframes = useProjectStore((state) => state.setClipKeyframes)
  const markers = useProjectStore((state) => state.markers)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const updateClip = useProjectStore((state) => state.updateClip)
  const setClipLabelColor = useProjectStore((state) => state.setClipLabelColor)
  const updateMarker = useProjectStore((state) => state.updateMarker)
  const deleteMarker = useProjectStore((state) => state.deleteMarker)
  const marker = markers.find((item) => item.id === selectedMarkerId)
  const localTime = clip ? Math.max(0, Math.min(clip.duration, playhead - clip.start)) : 0
  const shown = (prop: KeyframeProp) => (clip ? evaluateClipProp(clip, prop, clip.start + localTime) : 0)
  const editProp = (prop: KeyframeProp, value: number, session?: symbol) => {
    if (!clip) return
    if (!clip.keyframes?.[prop]?.length) {
      updateClip(clip.id, { [prop]: value }, session)
      return
    }
    const easing = clip.keyframes[prop]?.[0]?.easing ?? 'linear'
    setClipKeyframes(clip.id, setKeyframe(clip.keyframes, prop, localTime, value, easing, clip.duration))
  }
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
                <PercentField label="Position X" value={shown('x')} onChange={(x, session) => editProp('x', x, session)} />
                <PercentField label="Position Y" value={shown('y')} onChange={(y, session) => editProp('y', y, session)} />
                <label className="field" htmlFor="font-family">
                  Font
                  <select id="font-family" name="font-family" value={clip.fontFamily ?? 'KDCut Sans'} onChange={(event) => editClip(clip.id, { fontFamily: event.target.value })}>
                    {BUNDLED_FONTS.map((font) => <option key={font.id} value={font.family}>{font.label}</option>)}
                  </select>
                </label>
                <button type="button" className="btn btn-quiet" onClick={() => void loadLocalFonts()}>Use local fonts</button>
                <div className="field-pair">
                  <label className="field" htmlFor="stroke-color">Stroke
                    <input id="stroke-color" name="stroke-color" type="color" value={clip.strokeColor ?? '#000000'} onChange={(event) => editClip(clip.id, { strokeColor: event.target.value })} />
                  </label>
                  <label className="field" htmlFor="stroke-width">Stroke width
                    <input id="stroke-width" name="stroke-width" type="number" min={0} max={20} value={clip.strokeWidth ?? 4} onChange={(event) => editClip(clip.id, { strokeWidth: Number(event.target.value) })} />
                  </label>
                </div>
                <label className="field" htmlFor="text-align">Alignment
                  <select id="text-align" name="text-align" value={clip.textAlign ?? 'center'} onChange={(event) => editClip(clip.id, { textAlign: event.target.value as 'left' | 'center' | 'right' })}>
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
                <label className="field" htmlFor="line-spacing">Line spacing
                  <input id="line-spacing" name="line-spacing" type="number" min={0.8} max={3} step={0.1} value={clip.lineSpacing ?? 1.2} onChange={(event) => editClip(clip.id, { lineSpacing: Number(event.target.value) })} />
                </label>
                <label className="field" htmlFor="text-bg">Background
                  <input id="text-bg" name="text-bg" type="color" value={clip.backgroundColor && clip.backgroundColor.startsWith('#') ? clip.backgroundColor : '#000000'} onChange={(event) => editClip(clip.id, { backgroundColor: event.target.value })} />
                </label>
                <label className="field" htmlFor="shadow-color">Shadow
                  <input id="shadow-color" name="shadow-color" type="color" value={clip.shadowColor ?? '#000000'} onChange={(event) => editClip(clip.id, { shadowColor: event.target.value, shadowBlur: clip.shadowBlur ?? 8 })} />
                </label>
                <div className="field-pair">
                  <label className="field" htmlFor="text-anim-in">In animation
                    <select id="text-anim-in" name="text-anim-in" value={clip.textAnimIn ?? 'none'} onChange={(event) => editClip(clip.id, { textAnimIn: event.target.value as typeof clip.textAnimIn })}>
                      <option value="none">None</option>
                      <option value="fade">Fade</option>
                      <option value="pop">Pop</option>
                      <option value="typewriter">Typewriter</option>
                      <option value="slide">Slide</option>
                    </select>
                  </label>
                  <label className="field" htmlFor="text-anim-out">Out animation
                    <select id="text-anim-out" name="text-anim-out" value={clip.textAnimOut ?? 'none'} onChange={(event) => editClip(clip.id, { textAnimOut: event.target.value as typeof clip.textAnimOut })}>
                      <option value="none">None</option>
                      <option value="fade">Fade</option>
                      <option value="pop">Pop</option>
                      <option value="slide">Slide</option>
                    </select>
                  </label>
                </div>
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
                <VolumeField value={shown('volume')} onChange={(volume, session) => editProp('volume', volume, session)} />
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
                <PercentField label="Position X" value={shown('x')} onChange={(x, session) => editProp('x', x, session)} />
                <PercentField label="Position Y" value={shown('y')} onChange={(y, session) => editProp('y', y, session)} />
                <label className="field" htmlFor="clip-scale">
                  Scale
                  <input id="clip-scale" name="clip-scale" type="number" min={0.05} max={8} step={0.05} value={shown('scale')} onChange={(event) => editProp('scale', Number(event.target.value))} />
                </label>
                <label className="field" htmlFor="clip-rotation">
                  Rotation
                  <input id="clip-rotation" name="clip-rotation" type="number" step={1} value={shown('rotation')} onChange={(event) => editProp('rotation', Number(event.target.value))} />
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
            {clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated' ? (
              <section className="group" data-testid="clip-animation">
                <h3>Animation</h3>
                <label className="field" htmlFor="anim-in">In
                  <select id="anim-in" name="anim-in" value={clip.animIn ?? ''} onChange={(event) => updateClip(clip.id, { animIn: event.target.value || undefined })}>
                    <option value="">None</option>
                    {IN_PRESETS.map((preset) => <option key={preset} value={preset}>{preset.replaceAll('-', ' ')}</option>)}
                  </select>
                </label>
                <label className="field" htmlFor="anim-out">Out
                  <select id="anim-out" name="anim-out" value={clip.animOut ?? ''} onChange={(event) => updateClip(clip.id, { animOut: event.target.value || undefined })}>
                    <option value="">None</option>
                    {OUT_PRESETS.map((preset) => <option key={preset} value={preset}>{preset.replaceAll('-', ' ')}</option>)}
                  </select>
                </label>
                <label className="field" htmlFor="anim-combo">Combo
                  <select id="anim-combo" name="anim-combo" value={clip.animCombo ?? ''} onChange={(event) => updateClip(clip.id, { animCombo: event.target.value || undefined })}>
                    <option value="">None</option>
                    {COMBO_PRESETS.map((preset) => <option key={preset} value={preset}>{preset}</option>)}
                  </select>
                </label>
                <label className="field" htmlFor="anim-duration">Duration (seconds)
                  <input id="anim-duration" name="anim-duration" type="number" min={0.05} max={clip.duration} step={0.05} value={clip.animDuration ?? 0.5} onChange={(event) => updateClip(clip.id, { animDuration: Number(event.target.value) })} />
                </label>
                <button type="button" className="btn" onClick={() => updateClip(clip.id, { animIn: undefined, animOut: undefined, animCombo: undefined, animDuration: undefined })}>Remove animation</button>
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
                <PercentField label="Opacity" value={shown('opacity')} onChange={(opacity, session) => editProp('opacity', opacity, session)} />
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
            <DeviceTools clip={clip} />
            <ClipTools clip={clip} />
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
        <TranscriptPanel />
      </div>
    </aside>
  )
}
