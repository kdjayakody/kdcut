import { downloadBlob, exportTimeline } from '../lib/exportTimeline'
import { useProjectStore } from '../store/projectStore'

export function Header() {
  const projectName = useProjectStore((state) => state.projectName)
  const clips = useProjectStore((state) => state.clips)
  const assets = useProjectStore((state) => state.assets)
  const width = useProjectStore((state) => state.width)
  const height = useProjectStore((state) => state.height)
  const volume = useProjectStore((state) => state.volume)
  const muted = useProjectStore((state) => state.muted)
  const duration = useProjectStore((state) => state.duration)
  const exportProgress = useProjectStore((state) => state.exportProgress)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const statusMessage = useProjectStore((state) => state.statusMessage)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const setExportProgress = useProjectStore((state) => state.setExportProgress)
  const setBusyLabel = useProjectStore((state) => state.setBusyLabel)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)

  const exporting = exportProgress !== null

  const onExport = async () => {
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting.')
      return
    }
    setPlaying(false)
    setBusyLabel('Exporting locally…')
    setExportProgress(0)
    try {
      const result = await exportTimeline({
        clips,
        assets,
        width,
        height,
        duration: duration(),
        volume,
        muted,
        onProgress: setExportProgress,
      })
      downloadBlob(result.blob, result.filename)
      setStatusMessage(`Exported ${result.filename}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Export failed'
      setStatusMessage(message)
    } finally {
      setBusyLabel(null)
      setExportProgress(null)
    }
  }

  return (
    <header className="header">
      <div className="brand">
        <img src="./favicon.svg" alt="" />
        <div>
          <div>KDCut</div>
          <div style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 500 }}>
            {projectName} · 100% browser-based, offline-first open-source video editor
          </div>
        </div>
      </div>
      <div className="badge" data-testid="offline-badge">
        100% Offline • Files stay on your device
      </div>
      <div className="header-actions">
        {busyLabel ? <span className="header-status">{busyLabel}</span> : null}
        {!busyLabel && statusMessage ? (
          <span className="header-status" data-testid="status-message">
            {statusMessage}
          </span>
        ) : null}
        {exporting ? (
          <div style={{ width: 140 }}>
            <div className="progress">
              <span style={{ width: `${Math.round((exportProgress ?? 0) * 100)}%` }} />
            </div>
          </div>
        ) : null}
        <button
          className="btn btn-primary"
          data-testid="export-button"
          onClick={() => void onExport()}
          disabled={exporting}
        >
          Export
        </button>
      </div>
    </header>
  )
}
