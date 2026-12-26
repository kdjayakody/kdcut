import { useEffect, useState } from 'react'
import { Header } from './components/Header'
import { Inspector } from './components/Inspector'
import { MediaBin } from './components/MediaBin'
import { Preview } from './components/Preview'
import { ShortcutsModal } from './components/ShortcutsModal'
import { Timeline } from './components/Timeline'
import { useProjectStore } from './store/projectStore'

export default function App() {
  const [showShortcuts, setShowShortcuts] = useState(false)
  const hydrate = useProjectStore((state) => state.hydrate)
  const hydrated = useProjectStore((state) => state.hydrated)
  const persist = useProjectStore((state) => state.persist)
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const shuttleBackward = useProjectStore((state) => state.shuttleBackward)
  const pausePlayback = useProjectStore((state) => state.pausePlayback)
  const shuttleForward = useProjectStore((state) => state.shuttleForward)
  const stepFrame = useProjectStore((state) => state.stepFrame)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      ) {
        return
      }
      if (event.key === 'Escape' && showShortcuts) {
        setShowShortcuts(false)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (event.key === '?') {
        event.preventDefault()
        setShowShortcuts((open) => !open)
        return
      }
      if (event.code === 'Space') {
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
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected, pausePlayback, showShortcuts, shuttleBackward, shuttleForward, stepFrame, togglePlay])

  useEffect(() => {
    const id = window.setInterval(() => persist(), 1500)
    return () => window.clearInterval(id)
  }, [persist])

  if (!hydrated) {
    return (
      <div className="app-shell" style={{ placeItems: 'center', display: 'grid' }}>
        Loading KDCut…
      </div>
    )
  }

  return (
    <div className="app-shell" data-testid="app-shell">
      <Header />
      <div className="workspace">
        <MediaBin />
        <Preview />
        <Inspector />
      </div>
      <Timeline />
      <ShortcutsModal open={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </div>
  )
}
