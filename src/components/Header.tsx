import { useEffect, useRef, useState } from 'react'
import { exportAudioOnly, type AudioExportFormat } from '../lib/exportAudioOnly'
import { estimateAnimationBytes, exportAnimatedGif, exportAnimatedWebp } from '../lib/exportAnimation'
import { downloadPngSequence } from '../lib/exportImageSequence'
import { downloadBlob, exportCurrentFrame, exportTimeline, type FrameFormat } from '../lib/exportTimeline'
import { defaultExportFileName, formatByteSize, QUALITY_BITRATES, resolveExportSize, sanitizeExportFileName, type ExportSettings } from '../lib/exportSettings'
import { DEFAULT_EXPORT_TARGETS, exportTargetFileName } from '../lib/multiExport'
import { planTargetSize, targetBytesFromMegabytes } from '../lib/targetSize'
import { canUseWebCodecsExport } from '../lib/codecSupport'
import { exportMenuHint, markedExportRange } from '../lib/exportRange'
import { pickRecorderMimeType } from '../lib/mime'
import { useProjectStore } from '../store/projectStore'
import { ASPECT_PRESETS, PROJECT_FRAME_RATES } from '../types'
import { ExportDialog } from './ExportDialog'
import { Icon } from './Icon'

export function Header({ phone, onShowHistory, onShowUndoHistory }: { phone: boolean; onShowHistory?: () => void; onShowUndoHistory?: () => void }) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [animationEstimates, setAnimationEstimates] = useState<{ gif: number | null; webp: number | null }>({ gif: null, webp: null })
  const menuContainerRef = useRef<HTMLDivElement>(null)
  const exportButtonRef = useRef<HTMLButtonElement>(null)
  const exportAbortRef = useRef<AbortController | null>(null)

  const projectName = useProjectStore((state) => state.projectName)
  const clips = useProjectStore((state) => state.clips)
  const assets = useProjectStore((state) => state.assets)
  const width = useProjectStore((state) => state.width)
  const height = useProjectStore((state) => state.height)
  const playhead = useProjectStore((state) => state.playhead)
  const volume = useProjectStore((state) => state.volume)
  const muted = useProjectStore((state) => state.muted)
  const tracks = useProjectStore((state) => state.tracks)
  const duration = useProjectStore((state) => state.duration)
  const frameRate = useProjectStore((state) => state.frameRate)
  const inPoint = useProjectStore((state) => state.inPoint)
  const outPoint = useProjectStore((state) => state.outPoint)
  const setFrameRate = useProjectStore((state) => state.setFrameRate)
  const exportProgress = useProjectStore((state) => state.exportProgress)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const setCanvasSize = useProjectStore((state) => state.setCanvasSize)
  const setExportProgress = useProjectStore((state) => state.setExportProgress)
  const setBusyLabel = useProjectStore((state) => state.setBusyLabel)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)

  const exporting = exportProgress !== null
  const disabled = exporting || Boolean(busyLabel)
  const menuVisible = exportMenuOpen && !disabled
  const activePresetId =
    ASPECT_PRESETS.find((preset) => preset.width === width && preset.height === height)?.id ??
    ASPECT_PRESETS[0].id

  useEffect(() => {
    const onCancel = () => exportAbortRef.current?.abort()
    window.addEventListener('kdcut-cancel-export', onCancel)
    return () => window.removeEventListener('kdcut-cancel-export', onCancel)
  }, [])

  useEffect(() => {
    return useProjectStore.subscribe((state, prev) => {
      const nowDisabled = state.exportProgress !== null || Boolean(state.busyLabel)
      const wasDisabled = prev.exportProgress !== null || Boolean(prev.busyLabel)
      if (nowDisabled && !wasDisabled) {
        setExportMenuOpen(false)
      }
    })
  }, [])

  useEffect(() => {
    if (!menuVisible) return
    const onPointerDown = (event: PointerEvent) => {
      if (!menuContainerRef.current?.contains(event.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setExportMenuOpen(false)
        exportButtonRef.current?.focus()
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuVisible])

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    )
    if (items.length === 0) return
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(currentIndex + 1) % items.length].focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(currentIndex - 1 + items.length) % items.length].focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0].focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1].focus()
    }
  }

  const timelineDuration = duration()
  const exportRange = markedExportRange(inPoint, outPoint, timelineDuration)

  const onExport = async (settings?: ExportSettings, rangeMode: 'inout' | 'full' = 'inout') => {
    setExportMenuOpen(false)
    setExportDialogOpen(false)
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting.')
      return
    }
    setPlaying(false)
    const controller = new AbortController()
    exportAbortRef.current = controller
    setBusyLabel('Exporting locally…')
    setExportProgress(0)
    try {
      const useMarks = rangeMode !== 'full' && exportRange.marked
      const rangeStart = useMarks ? exportRange.start : 0
      const rangeEnd = useMarks ? exportRange.end : timelineDuration
      const size = settings
        ? resolveExportSize(settings.resolution, width, height)
        : { width, height }
      const mimeType = pickRecorderMimeType()
      const durationSec = Math.max(0.1, rangeEnd - rangeStart)
      const targetBytes = settings?.targetSizeMb ? targetBytesFromMegabytes(settings.targetSizeMb) : undefined
      const targetPlan = targetBytes
        ? planTargetSize({
            durationSec,
            targetBytes,
            width: size.width,
            height: size.height,
            frameRate: settings?.frameRate ?? frameRate,
            bitrateControl: await canUseWebCodecsExport(settings?.container ?? 'webm'),
          })
        : null
      if (targetPlan?.impossible) {
        throw new Error(targetPlan.warning ?? 'This target file size cannot be encoded.')
      }
      const jobs = [
        {
          width: size.width,
          height: size.height,
          fileName: settings
            ? sanitizeExportFileName(settings.fileName, settings.container)
            : undefined,
          container: settings?.container ?? (mimeType.includes('mp4') ? 'mp4' : 'webm'),
          exportTargetId: undefined as string | undefined,
        },
        ...DEFAULT_EXPORT_TARGETS.filter((target) => settings?.extraTargets.includes(target.id)).map((target) => ({
          width: target.width,
          height: target.height,
          fileName: exportTargetFileName(settings?.fileName ?? defaultExportFileName(projectName), target),
          container: target.container,
          exportTargetId: target.id,
        })),
      ]
      const names: string[] = []
      for (let index = 0; index < jobs.length; index += 1) {
        const job = jobs[index]
        setBusyLabel(jobs.length > 1 ? `Exporting ${index + 1} of ${jobs.length}…` : 'Exporting locally…')
        const result = await exportTimeline({
          clips,
          assets,
          width: job.width,
          height: job.height,
          duration: durationSec,
          startTime: rangeStart,
          frameRate: settings?.frameRate ?? frameRate,
          volume,
          muted,
          tracks,
          transitions: useProjectStore.getState().transitions,
          transparent: Boolean(settings?.transparent && (settings?.container ?? 'webm') === 'webm'),
          videoBitsPerSecond: targetPlan?.videoBitrate ?? (settings ? QUALITY_BITRATES[settings.quality] : undefined),
          container: job.container,
          fileName: job.fileName,
          targetBytes,
          exportTargetId: job.exportTargetId,
          signal: controller.signal,
          onProgress: (progress) => setExportProgress((index + progress) / jobs.length),
        })
        downloadBlob(result.blob, result.filename)
        names.push(result.filename)
      }
      setStatusMessage(names.length > 1 ? `Exported ${names.join(', ')}` : `Exported ${names[0]}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Export failed'
      setStatusMessage(message)
    } finally {
      exportAbortRef.current = null
      setBusyLabel(null)
      setExportProgress(null)
    }
  }

  const onExportAudio = async (format: AudioExportFormat) => {
    setExportMenuOpen(false)
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting audio.')
      return
    }
    setPlaying(false)
    setBusyLabel('Exporting audio locally…')
    setExportProgress(0)
    try {
      const rangeStart = inPoint ?? 0
      const rangeEnd = outPoint ?? duration()
      const result = await exportAudioOnly({
        clips,
        assets,
        tracks,
        transitions: useProjectStore.getState().transitions,
        duration: Math.max(0.1, rangeEnd - rangeStart),
        startTime: rangeStart,
        volume,
        muted,
        format,
        fileName: defaultExportFileName(projectName),
        onProgress: setExportProgress,
      })
      downloadBlob(result.blob, result.filename)
      setStatusMessage(`Exported ${result.filename}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio export failed'
      setStatusMessage(message)
    } finally {
      setBusyLabel(null)
      setExportProgress(null)
    }
  }

  const animationSizeLabel = (kind: 'gif' | 'webp') => {
    const bytes = animationEstimates[kind]
    return bytes ? 'About ' + formatByteSize(bytes) + '.' : 'Estimating size…'
  }

  useEffect(() => {
    if (!exportMenuOpen || clips.length === 0) return
    let cancelled = false
    const rangeStart = inPoint ?? 0
    const options = {
      clips,
      assets,
      tracks,
      width,
      height,
      startTime: rangeStart,
      duration: Math.max(0.1, (outPoint ?? duration()) - rangeStart),
      frameRate: Math.min(frameRate, 15),
      volume,
      muted,
    }
    void (async () => {
      try {
        const gif = await estimateAnimationBytes('gif', options)
        const webp = await estimateAnimationBytes('webp', options)
        if (!cancelled) setAnimationEstimates({ gif, webp })
      } catch {
        // Leave the estimate unavailable if a sample frame cannot be rendered.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [exportMenuOpen, clips, assets, tracks, width, height, inPoint, outPoint, duration, frameRate, volume, muted])

  const onExportAnimation = async (kind: 'gif' | 'webp') => {
    setExportMenuOpen(false)
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting an animation.')
      return
    }
    setPlaying(false)
    setBusyLabel(kind === 'gif' ? 'Exporting GIF…' : 'Exporting WebP…')
    setExportProgress(0)
    try {
      const rangeStart = inPoint ?? 0
      const rangeEnd = outPoint ?? duration()
      const options = {
        clips,
        assets,
        tracks,
        width,
        height,
        startTime: rangeStart,
        duration: Math.max(0.1, rangeEnd - rangeStart),
        frameRate: Math.min(frameRate, 15),
        volume,
        muted,
        fileName: defaultExportFileName(projectName),
        onProgress: setExportProgress,
      }
      const result = kind === 'gif' ? await exportAnimatedGif(options) : await exportAnimatedWebp(options)
      downloadBlob(result.blob, result.filename)
      setStatusMessage(`Exported ${result.filename}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Animation export failed'
      setStatusMessage(message)
    } finally {
      setBusyLabel(null)
      setExportProgress(null)
    }
  }

  const onExportPngSequence = async () => {
    setExportMenuOpen(false)
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting frames.')
      return
    }
    setPlaying(false)
    setBusyLabel('Exporting PNG sequence…')
    setExportProgress(0)
    try {
      const rangeStart = inPoint ?? 0
      const rangeEnd = outPoint ?? duration()
      const result = await downloadPngSequence({
        clips,
        assets,
        tracks,
        transitions: useProjectStore.getState().transitions,
        transparent: true,
        width,
        height,
        startTime: rangeStart,
        duration: Math.max(0.1, rangeEnd - rangeStart),
        frameRate,
        volume,
        muted,
        filePrefix: defaultExportFileName(projectName),
        onProgress: setExportProgress,
      })
      setStatusMessage(`Exported ${result.frameCount} PNG frames as ${result.filename}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'PNG sequence export failed'
      setStatusMessage(message)
    } finally {
      setBusyLabel(null)
      setExportProgress(null)
    }
  }

  const onExportFrame = async (format: FrameFormat) => {
    setExportMenuOpen(false)
    if (clips.length === 0) {
      setStatusMessage('Add clips to the timeline before exporting a frame.')
      return
    }
    setPlaying(false)
    setBusyLabel(`Saving ${format.toUpperCase()} frame…`)
    try {
      const result = await exportCurrentFrame({
        projectName,
        clips,
        assets,
        playhead,
        width,
        height,
        volume,
        muted,
        tracks,
        format,
      })
      downloadBlob(result.blob, result.filename)
      setStatusMessage(`Exported ${result.filename}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Frame export failed'
      setStatusMessage(message)
    } finally {
      setBusyLabel(null)
    }
  }

  return (
    <header className="header">
      <div className="brand">
        <img src="./favicon.svg" alt="" />
        <div className="brand-text">
          <h1>KDCut</h1>
          <span className="project-name">{projectName}</span>
        </div>
      </div>
      <div className="header-actions">
        <div className="badge" data-testid="offline-badge">
          <Icon name="lock" size={15} />
          Works offline. Files stay on your device.
        </div>
        <select
          id="aspect-preset"
          name="aspect-preset"
          className="preset-select"
          data-testid="aspect-preset"
          aria-label="Aspect ratio preset"
          value={activePresetId}
          disabled={exporting}
          onChange={(event) => {
            const preset = ASPECT_PRESETS.find((item) => item.id === event.target.value)
            if (preset) setCanvasSize(preset.width, preset.height)
          }}
        >
          {ASPECT_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {phone ? preset.shortLabel : preset.label}
            </option>
          ))}
        </select>
        <select
          id="project-fps"
          name="project-fps"
          className="preset-select"
          data-testid="project-fps"
          aria-label="Project frame rate"
          value={String(frameRate)}
          disabled={exporting}
          onChange={(event) => setFrameRate(Number(event.target.value))}
        >
          {PROJECT_FRAME_RATES.map((rate) => (
            <option key={rate} value={rate}>{rate} fps</option>
          ))}
        </select>
        {onShowUndoHistory ? (
          <button type="button" className="btn btn-quiet" data-testid="undo-history" onClick={onShowUndoHistory}>
            Edits
          </button>
        ) : null}
        {onShowHistory ? (
          <button type="button" className="btn btn-quiet" data-testid="version-history" onClick={onShowHistory}>
            History
          </button>
        ) : null}
        <div className="export-menu-wrapper" ref={menuContainerRef}>
          <button
            ref={exportButtonRef}
            type="button"
            className="btn btn-primary"
            data-testid="export-button"
            aria-haspopup="menu"
            aria-expanded={menuVisible}
            aria-controls={menuVisible ? 'export-menu' : undefined}
            onClick={() => {
              setExportMenuOpen((open) => {
                if (!open) setAnimationEstimates({ gif: null, webp: null })
                return !open
              })
            }}
            disabled={disabled}
          >
            <Icon name="export" />
            Export
          </button>
          {menuVisible ? (
            <div
              id="export-menu"
              className="export-menu"
              role="menu"
              aria-label="Export options"
              data-testid="export-menu"
              onKeyDown={onMenuKeyDown}
            >
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-video-option"
                onClick={() => {
                  setExportMenuOpen(false)
                  setExportDialogOpen(true)
                }}
              >
                <span className="export-menu-title">Export video</span>
                <span className="export-menu-hint">
                  {exportMenuHint(exportRange, 'WebM or MP4')}
                </span>
              </button>
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-audio-wav-option"
                onClick={() => void onExportAudio('wav')}
              >
                <span className="export-menu-title">Export audio WAV</span>
                <span className="export-menu-hint">
                  Mixed timeline soundtrack with clip volumes and muted tracks.
                </span>
              </button>
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-audio-compressed-option"
                onClick={() => void onExportAudio('compressed')}
              >
                <span className="export-menu-title">Export compressed audio</span>
                <span className="export-menu-hint">
                  Opus, M4A or MP3 when this browser can encode it. Otherwise WAV.
                </span>
              </button>
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-gif-option"
                onClick={() => void onExportAnimation('gif')}
              >
                <span className="export-menu-title">Animated GIF</span>
                <span className="export-menu-hint">
                  Local looping GIF of the marked range, up to 15 fps. {animationSizeLabel('gif')}
                </span>
              </button>
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-webp-option"
                onClick={() => void onExportAnimation('webp')}
              >
                <span className="export-menu-title">Animated WebP</span>
                <span className="export-menu-hint">
                  Smaller animation when this browser can encode WebP frames. {animationSizeLabel('webp')}
                </span>
              </button>
              <button
                type="button"
                className="export-menu-item"
                role="menuitem"
                data-testid="export-png-sequence-option"
                onClick={() => void onExportPngSequence()}
              >
                <span className="export-menu-title">PNG image sequence</span>
                <span className="export-menu-hint">
                  Numbered frames for the marked range, packed as a ZIP.
                </span>
              </button>
              <div className="export-menu-divider" role="separator" />
              <div role="group" aria-labelledby="export-frame-heading">
                <div
                  id="export-frame-heading"
                  className="export-menu-section"
                  role="presentation"
                >
                  Export current frame
                </div>
                <button
                  type="button"
                  className="export-menu-item"
                  role="menuitem"
                  data-testid="export-frame-png-option"
                  onClick={() => void onExportFrame('png')}
                >
                  <span className="export-menu-title">PNG still image</span>
                  <span className="export-menu-hint">
                    Sharpest quality, {width}×{height}
                  </span>
                </button>
                <button
                  type="button"
                  className="export-menu-item"
                  role="menuitem"
                  data-testid="export-frame-jpeg-option"
                  onClick={() => void onExportFrame('jpeg')}
                >
                  <span className="export-menu-title">JPEG still image</span>
                  <span className="export-menu-hint">
                    Smaller file, {width}×{height}
                  </span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <ExportDialog
        open={exportDialogOpen}
        projectName={projectName}
        projectWidth={width}
        projectHeight={height}
        duration={exportRange.duration}
        timelineDuration={timelineDuration}
        inPoint={inPoint}
        outPoint={outPoint}
        clips={clips}
        assets={assets}
        tracks={tracks}
        bitrateControl
        onClose={() => setExportDialogOpen(false)}
        onExport={(settings, rangeMode) => void onExport(settings, rangeMode)}
      />
    </header>
  )
}
