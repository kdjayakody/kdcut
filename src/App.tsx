import { useEffect } from 'react'
import { Header } from './components/Header'
import { Inspector } from './components/Inspector'
import { MediaBin } from './components/MediaBin'
import { Preview } from './components/Preview'
import { Timeline } from './components/Timeline'
import { useProjectStore } from './store/projectStore'

export default function App() {
  const hydrate = useProjectStore((state) => state.hydrate)
  const hydrated = useProjectStore((state) => state.hydrated)
  const persist = useProjectStore((state) => state.persist)
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }
      if (event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo()
        return
      }
      if (event.code === 'Space') {
        event.preventDefault()
        togglePlay()
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected, redo, togglePlay, undo])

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
    </div>
  )
}
