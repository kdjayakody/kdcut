import { useRef } from 'react'
import { useProjectStore } from '../store/projectStore'

export function Inspector() {
  const labelSession = useRef<symbol | undefined>(undefined)
  const clips = useProjectStore((state) => state.clips)
  const markers = useProjectStore((state) => state.markers)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const updateClip = useProjectStore((state) => state.updateClip)
  const updateMarker = useProjectStore((state) => state.updateMarker)
  const deleteMarker = useProjectStore((state) => state.deleteMarker)
  const clip = clips.find((item) => item.id === selectedClipId)
  const marker = markers.find((item) => item.id === selectedMarkerId)

  return (
    <aside className="panel inspector">
      <div className="panel-title">Inspector</div>
      <div className="inspector-body">
        {!clip && marker ? (
          <>
            <div>
              <div style={{ fontWeight: 700 }}>{marker.label || 'Marker'}</div>
              <div style={{ color: 'var(--muted)', fontSize: 12 }}>timeline marker</div>
            </div>
            <label className="field">
              Label
              <input
                type="text"
                data-testid="marker-label-input"
                key={marker.id}
                onFocus={() => { labelSession.current = Symbol() }}
                onBlur={() => { labelSession.current = undefined }}
                value={marker.label}
                onChange={(event) => updateMarker(marker.id, { label: event.target.value }, labelSession.current)}
              />
            </label>
            <label className="field">
              Time (seconds)
              <input
                type="number"
                min={0}
                step={0.01}
                data-testid="marker-time-input"
                value={Number(marker.time.toFixed(2))}
                onChange={(event) => updateMarker(marker.id, { time: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              Color
              <input
                type="color"
                data-testid="marker-color-input"
                value={marker.color}
                onChange={(event) => updateMarker(marker.id, { color: event.target.value })}
              />
            </label>
            <button
              className="btn"
              data-testid="delete-marker"
              onClick={() => deleteMarker(marker.id)}
            >
              Delete marker
            </button>
          </>
        ) : !clip ? (
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            Select a clip or marker on the timeline to edit its properties.
          </p>
        ) : (
          <>
            <div>
              <div style={{ fontWeight: 700 }}>{clip.name}</div>
              <div style={{ color: 'var(--muted)', fontSize: 12 }}>{clip.kind} clip</div>
            </div>
            <label className="field">
              Start (seconds)
              <input
                type="number"
                min={0}
                step={0.01}
                value={Number(clip.start.toFixed(2))}
                onChange={(event) => updateClip(clip.id, { start: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              Trim in
              <input
                type="number"
                min={0}
                step={0.01}
                value={Number(clip.trimIn.toFixed(2))}
                onChange={(event) => updateClip(clip.id, { trimIn: Number(event.target.value) })}
              />
            </label>
            <label className="field">
              Trim out
              <input
                type="number"
                min={0}
                step={0.01}
                value={Number(clip.trimOut.toFixed(2))}
                onChange={(event) => updateClip(clip.id, { trimOut: Number(event.target.value) })}
              />
            </label>
            {clip.kind !== 'text' && clip.kind !== 'image' ? (
              <label className="field">
                Volume
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={clip.volume}
                  onChange={(event) => updateClip(clip.id, { volume: Number(event.target.value) })}
                />
              </label>
            ) : null}
            {clip.kind !== 'audio' ? (
              <>
                <label className="field">
                  Opacity
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={clip.opacity}
                    onChange={(event) => updateClip(clip.id, { opacity: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  Fade in (seconds)
                  <input
                    type="number"
                    min={0}
                    max={Number(clip.duration.toFixed(2))}
                    step={0.05}
                    data-testid="fade-in-input"
                    value={Number((clip.fadeIn ?? 0).toFixed(2))}
                    onChange={(event) => {
                      const raw = event.target.value
                      updateClip(clip.id, { fadeIn: raw === '' ? 0 : Number(raw) })
                    }}
                  />
                </label>
                <label className="field">
                  Fade out (seconds)
                  <input
                    type="number"
                    min={0}
                    max={Number(clip.duration.toFixed(2))}
                    step={0.05}
                    data-testid="fade-out-input"
                    value={Number((clip.fadeOut ?? 0).toFixed(2))}
                    onChange={(event) => {
                      const raw = event.target.value
                      updateClip(clip.id, { fadeOut: raw === '' ? 0 : Number(raw) })
                    }}
                  />
                </label>
              </>
            ) : null}
            {clip.kind === 'text' ? (
              <>
                <label className="field">
                  Text
                  <textarea
                    data-testid="text-content"
                    rows={3}
                    value={clip.text ?? ''}
                    onChange={(event) => {
                      const value = event.target.value
                      const firstLine = value.trim().split('\n')[0]
                      updateClip(clip.id, {
                        text: value,
                        name: firstLine || 'Text overlay',
                      })
                    }}
                  />
                </label>
                <label className="field">
                  Font size
                  <input
                    type="number"
                    min={12}
                    max={160}
                    value={clip.fontSize ?? 48}
                    onChange={(event) => updateClip(clip.id, { fontSize: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  Color
                  <input
                    type="color"
                    value={clip.color ?? '#ffffff'}
                    onChange={(event) => updateClip(clip.id, { color: event.target.value })}
                  />
                </label>
                <label className="field">
                  Position X
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={clip.x ?? 0.5}
                    onChange={(event) => updateClip(clip.id, { x: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  Position Y
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={clip.y ?? 0.82}
                    onChange={(event) => updateClip(clip.id, { y: Number(event.target.value) })}
                  />
                </label>
                <label className="field">
                  Duration
                  <input
                    type="number"
                    min={0.1}
                    step={0.01}
                    value={Number(clip.duration.toFixed(2))}
                    onChange={(event) => updateClip(clip.id, { duration: Number(event.target.value) })}
                  />
                </label>
              </>
            ) : null}
          </>
        )}
      </div>
    </aside>
  )
}
