import { canDeleteFromButton } from './lib/shortcuts'
import { useEffect, useState } from 'react'
import { Header } from './components/Header'
import { Inspector } from './components/Inspector'
import { MediaBin } from './components/MediaBin'
import { Preview } from './components/Preview'
import { ShortcutsModal } from './components/ShortcutsModal'
import { Timeline } from './components/Timeline'
import { useLayoutMode } from './lib/useLayoutMode'
import { useProjectStore } from './store/projectStore'

export default function App() {
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [mobileSheet, setMobileSheet] = useState<'media' | 'inspector' | null>(null)
  const layoutMode = useLayoutMode()
  const hydrate = useProjectStore((state) => state.hydrate)
  const hydrated = useProjectStore((state) => state.hydrated)
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const copySelected = useProjectStore((state) => state.copySelected)
  const pasteClipboard = useProjectStore((state) => state.pasteClipboard)
  const duplicateSelected = useProjectStore((state) => state.duplicateSelected)
  const selectedMarkerId = useProjectStore((state) => state.selectedMarkerId)
  const deleteMarker = useProjectStore((state) => state.deleteMarker)
  const addMarker = useProjectStore((state) => state.addMarker)
  const jumpToPrevMarker = useProjectStore((state) => state.jumpToPrevMarker)
  const jumpToNextMarker = useProjectStore((state) => state.jumpToNextMarker)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const shuttleBackward = useProjectStore((state) => state.shuttleBackward)
  const pausePlayback = useProjectStore((state) => state.pausePlayback)
  const shuttleForward = useProjectStore((state) => state.shuttleForward)
  const stepFrame = useProjectStore((state) => state.stepFrame)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return
      const helpKey = event.key === '?' || (event.shiftKey && event.key === '/')
      if (event.repeat && (helpKey || event.code === 'Space' || ['j', 'l'].includes(event.key.toLowerCase()))) {
        if (event.target === document.body) event.preventDefault()
        return
      }
      const target = event.target as HTMLElement | null
      if (showShortcuts) {
        if (event.key === 'Escape' || (helpKey && !event.metaKey && !event.ctrlKey && !event.altKey)) {
          event.preventDefault()
          setShowShortcuts(false)
        }
        return
      }
      const tag = target?.tagName ?? ''
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target.isContentEditable)) {
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        copySelected()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        pasteClipboard()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        duplicateSelected()
        return
      }
      if (event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (helpKey) {
        event.preventDefault()
        setShowShortcuts((open) => !open)
        return
      }
      if (event.code === 'Space') {
        if (tag === 'BUTTON') return
        event.preventDefault()
        togglePlay()
        return
      }
      const lower = event.key.toLowerCase()
      if (lower === 'j') {
        event.preventDefault()
        shuttleBackward()
        return
      }
      if (lower === 'k') {
        event.preventDefault()
        pausePlayback()
        return
      }
      if (lower === 'l') {
        event.preventDefault()
        shuttleForward()
        return
      }
      if (lower === 'm') {
        event.preventDefault()
        addMarker()
        return
      }
      if (event.key === '[') {
        event.preventDefault()
        jumpToPrevMarker()
        return
      }
      if (event.key === ']') {
        event.preventDefault()
        jumpToNextMarker()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepFrame(-1)
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepFrame(1)
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (tag === 'BUTTON' && (!target || !canDeleteFromButton(target))) return
        event.preventDefault()
        if (selectedMarkerId) {
          deleteMarker(selectedMarkerId)
        } else {
          deleteSelected()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [addMarker, copySelected, deleteMarker, deleteSelected, duplicateSelected, jumpToNextMarker, jumpToPrevMarker, pasteClipboard, pausePlayback, redo, selectedMarkerId, showShortcuts, shuttleBackward, shuttleForward, stepFrame, togglePlay, undo])

  if (!hydrated) {
    return (
      <div className="app-shell" style={{ placeItems: 'center', display: 'grid' }}>
        Loading KDCut…
      </div>
    )
  }

  const phone = layoutMode === 'phone'

  return (
    <div className="app-shell" data-testid="app-shell" data-layout={layoutMode}>
      <Header />
      <div className="workspace">
        {phone ? null : <MediaBin />}
        <Preview />
        {phone ? null : <Inspector />}
      </div>
      <Timeline />
      {phone ? (
        <>
          {mobileSheet ? (
            <button
              type="button"
              className="sheet-backdrop"
              aria-label="Close panel"
              onClick={() => setMobileSheet(null)}
            />
          ) : null}
          <div
            className={`mobile-sheet ${mobileSheet === 'media' ? 'open' : ''}`}
            hidden={mobileSheet !== 'media'}
            data-testid="media-sheet"
          >
            <MediaBin onSampleLoaded={() => setMobileSheet(null)} />
          </div>
          <div
            className={`mobile-sheet ${mobileSheet === 'inspector' ? 'open' : ''}`}
            hidden={mobileSheet !== 'inspector'}
            data-testid="inspector-sheet"
          >
            <Inspector />
          </div>
          <nav className="mobile-dock" data-testid="mobile-dock" aria-label="Editor panels">
            <button
              type="button"
              className={`btn ${mobileSheet === 'media' ? 'btn-primary' : ''}`}
              data-testid="open-media-sheet"
              aria-pressed={mobileSheet === 'media'}
              onClick={() => setMobileSheet((sheet) => (sheet === 'media' ? null : 'media'))}
            >
              Media
            </button>
            <button
              type="button"
              className={`btn ${mobileSheet === 'inspector' ? 'btn-primary' : ''}`}
              data-testid="open-inspector-sheet"
              aria-pressed={mobileSheet === 'inspector'}
              onClick={() => setMobileSheet((sheet) => (sheet === 'inspector' ? null : 'inspector'))}
            >
              Properties
            </button>
          </nav>
        </>
      ) : null}
      <ShortcutsModal open={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </div>
  )
}
