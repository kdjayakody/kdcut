import { useEffect, useRef } from 'react'

interface ShortcutsModalProps {
  open: boolean
  onClose: () => void
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play / Pause' },
  { keys: ['J'], label: 'Rewind / shuttle backward (-1×, -2×, -4×)' },
  { keys: ['K'], label: 'Pause playback' },
  { keys: ['L'], label: 'Play / shuttle forward (1×, 2×, 4×)' },
  { keys: ['Shift+<', 'Shift+>'], label: 'Slower / faster preview playback' },
  { keys: ['←', '→'], label: 'Step backward / forward 1 frame' },
  { keys: ['=', '+'], label: 'Zoom timeline in at playhead' },
  { keys: ['-'], label: 'Zoom timeline out at playhead' },
  { keys: ['Ctrl/Cmd + Wheel'], label: 'Zoom timeline at pointer' },
  { keys: ['Delete', 'Backspace'], label: 'Delete selected clip(s) or marker' },
  { keys: ['Shift / Ctrl + Click'], label: 'Multi-select clips' },
  { keys: ['Ctrl/Cmd + C'], label: 'Copy selected clip(s)' },
  { keys: ['Ctrl/Cmd + V'], label: 'Paste clip(s) at playhead' },
  { keys: ['Ctrl/Cmd + D'], label: 'Duplicate selected clip(s)' },
  { keys: ['/'], label: 'Focus media search' },
  { keys: ['Esc'], label: 'Clear media search, then return to timeline' },
  { keys: ['Esc'], label: 'Clear clip or marker selection' },
  { keys: ['S'], label: 'Split selected clip at playhead' },
  { keys: ['Shift+S'], label: 'Split all tracks at playhead' },
  { keys: ['Ctrl/Cmd + A'], label: 'Select all clips' },
  { keys: ['Alt + ←', 'Alt + →'], label: 'Nudge selected clips by one frame' },
  { keys: ['Alt + Shift + ←', 'Alt + Shift + →'], label: 'Nudge selected clips by one second' },
  { keys: ['N'], label: 'Toggle snapping' },
  { keys: ['Ctrl/Cmd + G'], label: 'Group selected clips' },
  { keys: ['Ctrl/Cmd + Shift + G'], label: 'Ungroup selected clips' },
  { keys: ['M'], label: 'Add marker at playhead' },
  { keys: ['[', ']'], label: 'Jump to previous / next marker' },
  { keys: ['↑', '↓'], label: 'Jump to previous / next cut or marker' },
  { keys: ['Ctrl/Cmd + Z'], label: 'Undo' },
  { keys: ['Ctrl/Cmd + Shift + Z', 'Ctrl + Y'], label: 'Redo' },
  { keys: ['B'], label: 'Blade tool: click a clip to split it' },
  { keys: ['A', 'Esc'], label: 'Return to the select tool' },
  { keys: ['I', 'O'], label: 'Mark timeline in / out' },
  { keys: ['Ctrl/Cmd + Alt + C'], label: 'Copy clip attributes' },
  { keys: ['Ctrl/Cmd + Alt + V'], label: 'Paste clip attributes' },
  { keys: ['?'], label: 'Toggle this shortcuts help modal' },
]

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement
    closeButton.current?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      onKeyDown={(event) => {
        // Close is the only interactive element in this dialog.
        if (event.key === 'Tab') {
          event.preventDefault()
          closeButton.current?.focus()
        }
      }}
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
          <button ref={closeButton} className="btn" onClick={onClose} aria-label="Close shortcuts help">
            Close
          </button>
        </div>
        <div className="shortcut-list">
          <p className="shortcut-note">
            Editor shortcuts pause while a text field, slider, or dropdown has focus.
            Click the timeline to resume shortcuts.
            Jumping to cuts or markers keeps your clip selection.
          </p>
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
