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
  const deleteSelected = useProjectStore((state) => state.deleteSelected)
  const togglePlay = useProjectStore((state) => state.togglePlay)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName ?? ''
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target.isContentEditable)) {
        return
      }
      if (event.code === 'Space') {
        if (tag === 'BUTTON') return
        event.preventDefault()
        togglePlay()
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (tag === 'BUTTON') return
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected, togglePlay])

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
