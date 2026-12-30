import { useProjectStore } from '../store/projectStore'

export function UndoHistoryPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const historyEntries = useProjectStore((state) => state.historyEntries)
  const jumpHistory = useProjectStore((state) => state.jumpHistory)
  const past = useProjectStore((state) => state.past)
  const future = useProjectStore((state) => state.future)
  if (!open) return null
  const entries = historyEntries()
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="undo-history-panel">
      <div className="modal-card">
        <div className="modal-header">
          <h2 style={{ margin: 0, fontSize: 16 }}>Undo history</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
        <p className="hint">{past.length} past edits, {future.length} redo steps. Limit 50.</p>
        <div className="recovery-history">
          {entries.map((entry) => (
            <button
              key={`${entry.index}-${entry.label}`}
              type="button"
              className={`btn ${entry.current ? 'btn-primary' : ''}`}
              data-testid="undo-history-item"
              onClick={() => {
                if (entry.index <= past.length) jumpHistory(entry.index)
                onClose()
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
