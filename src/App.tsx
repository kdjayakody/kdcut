import { stepPreviewRate } from './lib/playback'
import { canDeleteFromButton } from './lib/shortcuts'
import { actionForChord, chordFromEvent, loadKeymap } from './lib/keymap'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Header } from './components/Header'
import { RecoveryDialog } from './components/RecoveryDialog'
import { Inspector } from './components/Inspector'
import { MediaBin } from './components/MediaBin'
import { Preview } from './components/Preview'
import { Icon } from './components/Icon'
import { ShortcutsModal } from './components/ShortcutsModal'
import { StatusToast } from './components/StatusToast'
import { UpdateNotice } from './components/UpdateNotice'
import { Timeline, type TimelineHandle } from './components/Timeline'
import { UndoHistoryPanel } from './components/UndoHistoryPanel'
import { listRecoveryEntries, markSessionActive, markSessionClean, wasUncleanShutdown, type RecoveryEntry } from './lib/recovery'
import { useLayoutMode } from './lib/useLayoutMode'
import { loadEngineCore } from './engine/core'
import { probeCodecSupport } from './lib/codecSupport'
import { restoreDeviceCaches, switchMulticamAngle } from './lib/deviceActions'
import { useProjectStore } from './store/projectStore'

export default function App() {
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [recoveryOffer, setRecoveryOffer] = useState<RecoveryEntry | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [undoHistoryOpen, setUndoHistoryOpen] = useState(false)
  const [mobileSheet, setMobileSheet] = useState<'media' | 'inspector' | null>(null)
  const layoutMode = useLayoutMode()
  const phone = layoutMode === 'phone'
  const mediaSheetRef = useRef<HTMLDivElement>(null)
  const inspectorSheetRef = useRef<HTMLDivElement>(null)
  const mediaButtonRef = useRef<HTMLButtonElement>(null)
  const inspectorButtonRef = useRef<HTMLButtonElement>(null)
  const mediaSearchRef = useRef<HTMLInputElement>(null)
  const timelineRef = useRef<TimelineHandle>(null)
  const previousSheet = useRef<typeof mobileSheet>(null)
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
  const jumpToEditPoint = useProjectStore((state) => state.jumpToEditPoint)
  const togglePlay = useProjectStore((state) => state.togglePlay)
  const previewRate = useProjectStore((state) => state.previewRate)
  const setPreviewRate = useProjectStore((state) => state.setPreviewRate)
  const undo = useProjectStore((state) => state.undo)
  const redo = useProjectStore((state) => state.redo)
  const shuttleBackward = useProjectStore((state) => state.shuttleBackward)
  const pausePlayback = useProjectStore((state) => state.pausePlayback)
  const shuttleForward = useProjectStore((state) => state.shuttleForward)
  const stepFrame = useProjectStore((state) => state.stepFrame)

  useEffect(() => {
    void hydrate().then(async () => {
      await restoreDeviceCaches()
      if (wasUncleanShutdown()) {
        const entries = await listRecoveryEntries()
        if (entries[0]) setRecoveryOffer(entries[0])
      }
      markSessionActive()
    })
    const onHide = () => markSessionClean()
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  }, [hydrate])

  useEffect(() => {
    void loadEngineCore()
    void probeCodecSupport()
  }, [])

  useLayoutEffect(() => {
    if (!phone) {
      previousSheet.current = null
      return
    }
    if (mobileSheet === 'media') {
      mediaSheetRef.current?.focus()
    } else if (mobileSheet === 'inspector') {
      inspectorSheetRef.current?.focus()
    } else if (previousSheet.current === 'media') {
      mediaButtonRef.current?.focus()
    } else if (previousSheet.current === 'inspector') {
      inspectorButtonRef.current?.focus()
    }
    previousSheet.current = mobileSheet
  }, [phone, mobileSheet])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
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
      if (phone && mobileSheet && event.key === 'Escape') {
        event.preventDefault()
        setMobileSheet(null)
        return
      }
      const tag = target?.tagName ?? ''
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target.isContentEditable)) {
        return
      }
      const mapped = actionForChord(loadKeymap(), chordFromEvent(event))
      if (mapped) {
        const store = useProjectStore.getState()
        const run = (fn: () => void) => {
          event.preventDefault()
          fn()
        }
        if (mapped === 'undo') return run(() => undo())
        if (mapped === 'redo') return run(() => redo())
        if (mapped === 'copy') return run(() => copySelected())
        if (mapped === 'paste') return run(() => pasteClipboard())
        if (mapped === 'duplicate') return run(() => duplicateSelected())
        if (mapped === 'copyAttrs') return run(() => store.copyAttributes())
        if (mapped === 'pasteAttrs') return run(() => store.pasteAttributes())
        if (mapped === 'blade') return run(() => store.setTool(store.tool === 'blade' ? 'select' : 'blade'))
        if (mapped === 'selectTool') return run(() => store.setTool('select'))
        if (mapped === 'markIn') return run(() => store.markIn())
        if (mapped === 'markOut') return run(() => store.markOut())
        if (mapped === 'playPause') {
          if (tag === 'BUTTON') return
          return run(() => togglePlay())
        }
        if (mapped === 'shuttleBack') return run(() => shuttleBackward())
        if (mapped === 'pause') return run(() => pausePlayback())
        if (mapped === 'shuttleForward') return run(() => shuttleForward())
        if (mapped === 'rateDown') return run(() => setPreviewRate(stepPreviewRate(previewRate, -1)))
        if (mapped === 'rateUp') return run(() => setPreviewRate(stepPreviewRate(previewRate, 1)))
        if (mapped === 'stepBack') return run(() => stepFrame(-1))
        if (mapped === 'stepForward') return run(() => stepFrame(1))
        if (mapped === 'zoomIn') return run(() => timelineRef.current?.zoomAtPlayhead(1))
        if (mapped === 'zoomOut') return run(() => timelineRef.current?.zoomAtPlayhead(-1))
        if (mapped === 'search') {
          return run(() => {
            if (phone) setMobileSheet('media')
            setTimeout(() => mediaSearchRef.current?.focus(), 0)
          })
        }
        if (mapped === 'marker') return run(() => addMarker())
        if (mapped === 'prevMarker') return run(() => jumpToPrevMarker())
        if (mapped === 'nextMarker') return run(() => jumpToNextMarker())
        if (mapped === 'nextCut') return run(() => jumpToEditPoint(1))
        if (mapped === 'prevCut') return run(() => jumpToEditPoint(-1))
        if (mapped === 'help') return run(() => setShowShortcuts((open) => !open))
        if (mapped === 'trimMode') return run(() => store.setTrimMode(!store.trimMode))
        if (mapped === 'trimNudgeLeft') return run(() => store.numericTrim(-1))
        if (mapped === 'trimNudgeRight') return run(() => store.numericTrim(1))
        if (mapped === 'delete') {
          if (tag === 'BUTTON' && (!target || !canDeleteFromButton(target))) return
          return run(() => {
            if (selectedMarkerId) deleteMarker(selectedMarkerId)
            else deleteSelected()
          })
        }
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
      if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        useProjectStore.getState().copyAttributes()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.altKey && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        useProjectStore.getState().pasteAttributes()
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

      if (/^[1-9]$/.test(event.key) && useProjectStore.getState().clips.some((clip) => clip.multicamGroupId)) {
        event.preventDefault()
        switchMulticamAngle(Number(event.key))
        return
      }
      if (event.key.toLowerCase() === 'b') {
        event.preventDefault()
        const tool = useProjectStore.getState().tool
        useProjectStore.getState().setTool(tool === 'blade' ? 'select' : 'blade')
        return
      }
      if ((event.key.toLowerCase() === 'a' || event.key === 'Escape') && useProjectStore.getState().tool !== 'select') {
        event.preventDefault()
        useProjectStore.getState().setTool('select')
        return
      }
      if (event.key.toLowerCase() === 'i') {
        event.preventDefault()
        useProjectStore.getState().markIn()
        return
      }
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault()
        useProjectStore.getState().markOut()
        return
      }

      if (event.shiftKey && (event.key === '<' || event.key === '>' || event.key === ',' || event.key === '.')) {
        event.preventDefault()
        const direction = event.key === '>' || event.key === '.' ? 1 : -1
        setPreviewRate(stepPreviewRate(previewRate, direction))
        return
      }
      if (event.key === '=' || event.key === '+' || event.key === '-') {
        event.preventDefault()
        timelineRef.current?.zoomAtPlayhead(event.key === '-' ? -1 : 1)
        return
      }
      if (helpKey) {
        event.preventDefault()
        setShowShortcuts((open) => !open)
        return
      }
      if (event.key === '/') {
        event.preventDefault()
        if (phone) setMobileSheet('media')
        setTimeout(() => mediaSearchRef.current?.focus(), 0)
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
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        jumpToEditPoint(1)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        jumpToEditPoint(-1)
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
  }, [addMarker, copySelected, deleteMarker, deleteSelected, duplicateSelected, jumpToEditPoint, jumpToNextMarker, jumpToPrevMarker, mobileSheet, pasteClipboard, pausePlayback, phone, previewRate, redo, selectedMarkerId, setPreviewRate, showShortcuts, shuttleBackward, shuttleForward, stepFrame, togglePlay, undo])

  if (!hydrated) {
    return (
      <div className="app-shell" style={{ placeItems: 'center', display: 'grid' }}>
        Loading KDCut…
      </div>
    )
  }

  return (
    <div className="app-shell" data-testid="app-shell" data-layout={layoutMode}>
      <Header phone={phone} onShowHistory={() => setHistoryOpen(true)} onShowUndoHistory={() => setUndoHistoryOpen(true)} />
      <div className="workspace">
        {phone ? null : <MediaBin searchRef={mediaSearchRef} />}
        <Preview />
        {phone ? null : <Inspector />}
      </div>
      <Timeline ref={timelineRef} onShowShortcuts={() => setShowShortcuts(true)} />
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
            id="mobile-media-sheet"
            ref={mediaSheetRef}
            role="dialog"
            aria-label="Media"
            tabIndex={-1}
          >
            <MediaBin searchRef={mediaSearchRef} onSampleLoaded={() => setMobileSheet(null)} onClose={() => setMobileSheet(null)} />
          </div>
          <div
            className={`mobile-sheet ${mobileSheet === 'inspector' ? 'open' : ''}`}
            hidden={mobileSheet !== 'inspector'}
            data-testid="inspector-sheet"
            id="mobile-inspector-sheet"
            ref={inspectorSheetRef}
            role="dialog"
            aria-label="Properties"
            tabIndex={-1}
          >
            <Inspector onClose={() => setMobileSheet(null)} onShowUndoHistory={() => setUndoHistoryOpen(true)} />
          </div>
          <nav className="mobile-dock" data-testid="mobile-dock" aria-label="Editor panels">
            <button
              type="button"
              className="btn dock-btn"
              data-testid="open-media-sheet"
              ref={mediaButtonRef}
              aria-controls="mobile-media-sheet"
              aria-haspopup="dialog"
              aria-pressed={mobileSheet === 'media'}
              onClick={() => setMobileSheet((sheet) => (sheet === 'media' ? null : 'media'))}
            >
              <Icon name="video" />
              Media
            </button>
            <button
              type="button"
              className="btn dock-btn"
              data-testid="open-inspector-sheet"
              ref={inspectorButtonRef}
              aria-controls="mobile-inspector-sheet"
              aria-haspopup="dialog"
              aria-pressed={mobileSheet === 'inspector'}
              onClick={() => setMobileSheet((sheet) => (sheet === 'inspector' ? null : 'inspector'))}
            >
              <Icon name="sliders" />
              Properties
            </button>
          </nav>
        </>
      ) : null}
      <StatusToast />
      <UpdateNotice />
      <ShortcutsModal open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <UndoHistoryPanel open={undoHistoryOpen} onClose={() => setUndoHistoryOpen(false)} />
      <RecoveryDialog
        offer={recoveryOffer}
        historyOpen={historyOpen}
        onCloseOffer={() => setRecoveryOffer(null)}
        onCloseHistory={() => setHistoryOpen(false)}
      />
    </div>
  )
}
