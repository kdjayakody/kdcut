interface ShortcutsModalProps {
  open: boolean
  onClose: () => void
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play / Pause' },
  { keys: ['J'], label: 'Rewind / shuttle backward (-1×, -2×, -4×)' },
  { keys: ['K'], label: 'Pause playback' },
  { keys: ['L'], label: 'Play / shuttle forward (1×, 2×, 4×)' },
  { keys: ['←', '→'], label: 'Step backward / forward 1 frame' },
  { keys: ['Delete', 'Backspace'], label: 'Delete selected clip' },
  { keys: ['?'], label: 'Toggle this shortcuts help modal' },
]

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      data-testid="shortcuts-modal"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h2 id="shortcuts-modal-title" style={{ margin: 0, fontSize: 16 }}>
            Keyboard Shortcuts
          </h2>
          <button className="btn" onClick={onClose} aria-label="Close shortcuts help">
            Close
          </button>
        </div>
        <div className="shortcut-list">
          {SHORTCUTS.map((item) => (
            <div className="shortcut-row" key={item.label}>
              <span>{item.label}</span>
              <span className="shortcut-keys">
                {item.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
