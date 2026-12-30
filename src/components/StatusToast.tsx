import { useEffect } from 'react'
import { useProjectStore } from '../store/projectStore'

const MESSAGE_MS = 6000

/** Floating status and progress, so messages never move the editor layout. */
export function StatusToast() {
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const exportProgress = useProjectStore((state) => state.exportProgress)
  const saveFailed = useProjectStore((state) => state.saveFailed)
  const message = useProjectStore((state) => state.statusMessage)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)

  useEffect(() => {
    if (!message || busyLabel) return
    const timer = window.setTimeout(() => setStatusMessage(null), MESSAGE_MS)
    return () => window.clearTimeout(timer)
  }, [busyLabel, message, setStatusMessage])

  const text = busyLabel ?? (saveFailed ? 'Autosave failed. Keep this tab open.' : message)
  const percent = exportProgress === null ? null : Math.round(exportProgress * 100)

  return (
    <div className={`toast ${text ? 'open' : ''} ${saveFailed && !busyLabel ? 'error' : ''}`}>
      {busyLabel ? <span className="spinner" aria-hidden="true" /> : null}
      <div role="status" aria-atomic="true" data-testid="status-message">
        {text}
      </div>
      {percent === null ? null : (
        <>
          <div
            className="progress"
            role="progressbar"
            aria-label="Export progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <span className="toast-percent">{percent}%</span>
          <button
            type="button"
            className="btn btn-quiet"
            data-testid="export-cancel"
            onClick={() => window.dispatchEvent(new Event('kdcut-cancel-export'))}
          >
            Cancel
          </button>
        </>
      )}
    </div>
  )
}
