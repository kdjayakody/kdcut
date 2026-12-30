import { useEffect, useState } from 'react'
import { listRecoveryEntries, type RecoveryEntry } from '../lib/recovery'
import { useProjectStore } from '../store/projectStore'

export function RecoveryDialog({
  offer,
  historyOpen,
  onCloseOffer,
  onCloseHistory,
}: {
  offer: RecoveryEntry | null
  historyOpen: boolean
  onCloseOffer: () => void
  onCloseHistory: () => void
}) {
  const [entries, setEntries] = useState<RecoveryEntry[]>([])
  const restoreSnapshot = useProjectStore((state) => state.restoreSnapshot)

  useEffect(() => {
    if (!historyOpen) return
    void listRecoveryEntries().then(setEntries)
  }, [historyOpen])

  if (!offer && !historyOpen) return null

  const restore = async (entry: RecoveryEntry) => {
    if (!window.confirm(`Restore the version from ${new Date(entry.savedAt).toLocaleString()}?`)) return
    await restoreSnapshot(entry.snapshot)
    onCloseOffer()
    onCloseHistory()
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="recovery-dialog">
      <div className="modal-card">
        <div className="modal-header">
          <h2 style={{ margin: 0, fontSize: 16 }}>
            {offer ? 'Restore unsaved work?' : 'Version history'}
          </h2>
          <button type="button" className="btn" onClick={() => { onCloseOffer(); onCloseHistory() }}>
            Close
          </button>
        </div>
        {offer ? (
          <>
            <p className="hint">
              KDCut closed unexpectedly. You can restore the latest recovery snapshot or keep the current project.
            </p>
            <div className="recovery-actions">
              <button type="button" className="btn btn-primary" data-testid="recovery-restore-latest" onClick={() => void restore(offer)}>
                Restore latest snapshot
              </button>
              <button type="button" className="btn" onClick={onCloseOffer}>
                Keep current project
              </button>
            </div>
          </>
        ) : (
          <div className="recovery-history">
            {entries.length === 0 ? <p className="hint">No recovery snapshots yet.</p> : null}
            {entries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="btn"
                data-testid="recovery-history-item"
                onClick={() => void restore(entry)}
              >
                {new Date(entry.savedAt).toLocaleString()} · {entry.snapshot.projectName} · {entry.snapshot.clips.length} clips
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
