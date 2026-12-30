import { useEffect, useRef } from 'react'

export interface ClipMenuAction {
  id: string
  label: string
  disabled?: boolean
  onSelect: () => void
}

export function ClipContextMenu({
  x,
  y,
  actions,
  onClose,
  openedAt,
}: {
  x: number
  y: number
  actions: ClipMenuAction[]
  onClose: () => void
  /** Timestamp of a touch long-press that opened the menu; the release click is ignored. */
  openedAt?: number
}) {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    const left = Math.min(x, window.innerWidth - rect.width - 8)
    const top = Math.min(y, window.innerHeight - rect.height - 8)
    menu.style.left = `${Math.max(8, left)}px`
    menu.style.top = `${Math.max(8, top)}px`
    menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={menuRef}
      className="clip-context-menu"
      role="menu"
      data-testid="clip-context-menu"
      style={{ left: x, top: y }}
      onKeyDown={(event) => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
        const index = items.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          items[(index + 1) % items.length]?.focus()
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          items[(index - 1 + items.length) % items.length]?.focus()
        }
      }}
    >
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          role="menuitem"
          className="btn btn-quiet"
          disabled={action.disabled}
          onClick={() => {
            if (openedAt !== undefined && performance.now() - openedAt < 700) return
            action.onSelect()
            onClose()
          }}
        >
          {action.label}
        </button>
      ))}
    </div>
  )
}
