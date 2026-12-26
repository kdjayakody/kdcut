import { useProjectStore } from '../store/projectStore'

export function Inspector() {
  const clips = useProjectStore((state) => state.clips)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const updateClip = useProjectStore((state) => state.updateClip)
  const clip = clips.find((item) => item.id === selectedClipId)

  return (
    <aside className="panel inspector">
      <div className="panel-title">Inspector</div>
      <div className="inspector-body">
        {!clip ? (
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            Select a clip on the timeline to edit start time, trim, volume, opacity, or text.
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
