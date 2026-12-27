import { useRef, useState } from 'react'
import { ACCEPT_MEDIA } from '../lib/mime'
import { formatDuration } from '../lib/time'
import { useProjectStore } from '../store/projectStore'

export function MediaBin({ onSampleLoaded }: { onSampleLoaded?: () => void } = {}) {
  const assets = useProjectStore((state) => state.assets)
  const clips = useProjectStore((state) => state.clips)
  const importFiles = useProjectStore((state) => state.importFiles)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  return (
    <aside className="panel media-bin">
      <div className="panel-title">Media Bin</div>
      <div
        className={`dropzone ${dragging ? 'active' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          if (busyLabel) event.dataTransfer.dropEffect = 'none'
          setDragging(!busyLabel)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          void importFiles(event.dataTransfer.files)
        }}
      >
        <div style={{ marginBottom: 10 }}>Drop video, audio, or images here</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => inputRef.current?.click()} disabled={Boolean(busyLabel)}>
            Import files
          </button>
          <button
            className="btn btn-primary"
            data-testid="load-sample"
            onClick={() => {
              if (
                (assets.length > 0 || clips.length > 0) &&
                !window.confirm(
                  'Replace your current project with the sample project? Your current timeline and local media will be cleared.',
                )
              ) {
                return
              }
              void loadSampleProject().then(() => onSampleLoaded?.())
            }}
            disabled={Boolean(busyLabel)}
          >
            Load Sample Project
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_MEDIA}
          multiple
          disabled={Boolean(busyLabel)}
          hidden
          onChange={(event) => {
            if (event.target.files) void importFiles(event.target.files)
            event.target.value = ''
          }}
        />
      </div>
      <div className="asset-list">
        {assets.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: 13, padding: '0 4px' }}>
            No media yet. Import a file or load the sample project to try the timeline instantly.
          </p>
        ) : (
          assets.map((asset) => (
            <div className="asset-card" key={asset.id}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{asset.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                  {asset.kind} · {formatDuration(asset.duration)}
                </div>
              </div>
              <button
                className="btn"
                aria-label={`Add ${asset.name} to timeline`}
                onClick={() => addAssetToTimeline(asset.id)}
              >
                Add
              </button>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
