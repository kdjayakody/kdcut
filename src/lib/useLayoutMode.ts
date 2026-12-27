import { useEffect, useState } from 'react'
import { layoutModeForSize, type LayoutMode } from './layout'

function readLayoutMode(): LayoutMode {
  if (typeof window === 'undefined') return 'desktop'
  return layoutModeForSize(window.innerWidth, window.innerHeight)
}

export function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(readLayoutMode)

  useEffect(() => {
    const update = () => setMode(readLayoutMode())
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  return mode
}
