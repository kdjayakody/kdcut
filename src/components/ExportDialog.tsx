import { useEffect, useId, useRef, useState } from 'react'
import { listExportFormats, type ExportFormatChoice } from '../lib/codecSupport'
import {
  EXPORT_FRAME_RATES,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  estimateExportBytes,
  formatByteSize,
  loadExportSettings,
  resolveExportSize,
  saveExportSettings,
  type ExportSettings,
} from '../lib/exportSettings'
import { describeExportRange, markedExportRange } from '../lib/exportRange'
import { DEFAULT_EXPORT_TARGETS } from '../lib/multiExport'
import { planTargetSize, TARGET_SIZE_PRESETS_MB, targetBytesFromMegabytes } from '../lib/targetSize'
import { planSmartExport } from '../lib/smartExport'
import type { MediaAsset, TimelineClip, Track } from '../types'

export function ExportDialog({
  open,
  projectName,
  projectWidth,
  projectHeight,
  duration,
  timelineDuration,
  inPoint,
  outPoint,
  clips,
  assets,
  tracks,
  bitrateControl,
  onClose,
  onExport,
}: {
  open: boolean
  projectName: string
  projectWidth: number
  projectHeight: number
  duration: number
  timelineDuration: number
  inPoint: number | null
  outPoint: number | null
  clips: TimelineClip[]
  assets: MediaAsset[]
  tracks: Track[]
  bitrateControl: boolean
  onClose: () => void
  onExport: (settings: ExportSettings, rangeMode: 'inout' | 'full') => void
}) {
  const titleId = useId()
  const firstFieldRef = useRef<HTMLSelectElement>(null)
  const [settings, setSettings] = useState<ExportSettings>(() => loadExportSettings(projectName))
  const [openedFor, setOpenedFor] = useState<string | null>(open ? projectName : null)
  const [formats, setFormats] = useState<ExportFormatChoice[]>([])
  const [rangeMode, setRangeMode] = useState<'inout' | 'full'>('inout')

  if (open && openedFor !== projectName) {
    setOpenedFor(projectName)
    setSettings(loadExportSettings(projectName))
    setRangeMode('inout')
  } else if (!open && openedFor !== null) {
    setOpenedFor(null)
  }

  useEffect(() => {
    if (!open) return
    firstFieldRef.current?.focus()
  }, [open, projectName])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void listExportFormats().then((next) => {
      if (cancelled) return
      setFormats(next)
      setSettings((current) => {
        const selected = next.find((item) => item.container === current.container)
        if (selected?.available) return current
        const fallback = next.find((item) => item.available)
        return fallback ? { ...current, container: fallback.container } : current
      })
    })
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const marked = markedExportRange(inPoint, outPoint, timelineDuration)
  const full = markedExportRange(null, null, timelineDuration)
  const activeRange = marked.marked && rangeMode === 'inout' ? marked : full
  const size = resolveExportSize(settings.resolution, projectWidth, projectHeight)
  const estimate = estimateExportBytes(activeRange.duration || duration, settings.quality)
  const targetPlan = settings.targetSizeMb
    ? planTargetSize({
        durationSec: activeRange.duration || duration,
        targetBytes: targetBytesFromMegabytes(settings.targetSizeMb),
        width: size.width,
        height: size.height,
        frameRate: settings.frameRate,
        bitrateControl,
      })
    : null
  const smartPlan = settings.smartExport
    ? planSmartExport({
        clips,
        assets,
        tracks,
        startTime: activeRange.start,
        duration: activeRange.duration || duration,
        width: size.width,
        height: size.height,
      })
    : null

  return (
    <div className="modal-backdrop" data-testid="export-dialog-backdrop">
      <div
        className="modal-card export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="export-dialog"
      >
        <div className="modal-header">
          <h2 id={titleId}>Export video</h2>
          <button type="button" className="btn btn-quiet" onClick={onClose} aria-label="Close export settings">
            Close
          </button>
        </div>
        <form
          className="export-dialog-form"
          onSubmit={(event) => {
            event.preventDefault()
            saveExportSettings(settings)
            if (targetPlan?.impossible) return
            onExport(settings, marked.marked ? rangeMode : 'full')
          }}
        >
          <label className="field" htmlFor="export-resolution">
            Resolution
            <select
              ref={firstFieldRef}
              id="export-resolution"
              name="export-resolution"
              value={settings.resolution}
              onChange={(event) => setSettings({ ...settings, resolution: event.target.value as ExportSettings['resolution'] })}
            >
              {EXPORT_RESOLUTIONS.map((item) => (
                <option key={item} value={item}>
                  {item === 'project' ? `Project (${projectWidth}×${projectHeight})` : item.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor="export-format">
            Format
            <select
              id="export-format"
              name="export-format"
              value={settings.container}
              onChange={(event) => setSettings({ ...settings, container: event.target.value as ExportSettings['container'] })}
            >
              {(formats.length > 0 ? formats : [
                { container: 'mp4' as const, label: 'MP4 (H.264/AAC)', available: true },
                { container: 'webm' as const, label: 'WebM (VP9/Opus)', available: true },
              ]).map((item) => (
                <option key={item.container} value={item.container} disabled={!item.available}>
                  {item.available ? item.label : `${item.label} — unavailable`}
                </option>
              ))}
            </select>
          </label>
          {formats.some((item) => !item.available) ? (
            <p className="export-estimate" data-testid="export-format-help">
              {formats.filter((item) => !item.available).map((item) => item.reason).filter(Boolean).join(' ')}
            </p>
          ) : null}
          <label className="field" htmlFor="export-fps">
            Frame rate
            <select
              id="export-fps"
              name="export-fps"
              value={settings.frameRate}
              onChange={(event) => setSettings({ ...settings, frameRate: Number(event.target.value) as ExportSettings['frameRate'] })}
            >
              {EXPORT_FRAME_RATES.map((rate) => (
                <option key={rate} value={rate}>{rate} fps</option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor="export-quality">
            Quality
            <select
              id="export-quality"
              name="export-quality"
              value={settings.quality}
              onChange={(event) => setSettings({ ...settings, quality: event.target.value as ExportSettings['quality'] })}
            >
              {EXPORT_QUALITIES.map((quality) => (
                <option key={quality} value={quality}>{quality}</option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor="export-transparent">
            <input
              id="export-transparent"
              name="export-transparent"
              data-testid="export-transparent"
              type="checkbox"
              checked={settings.transparent}
              disabled={settings.container !== 'webm'}
              onChange={(event) => setSettings({ ...settings, transparent: event.target.checked })}
            />
            Transparent background
          </label>
          {settings.container !== 'webm' ? (
            <p className="hint">Transparent export needs WebM. MP4 does not keep an alpha channel.</p>
          ) : (
            <p className="hint">WebM keeps transparency when the browser encoder supports VP9 alpha. PNG sequences also keep alpha.</p>
          )}
          <label className="field" htmlFor="export-filename">
            File name
            <input
              id="export-filename"
              name="export-filename"
              value={settings.fileName}
              onChange={(event) => setSettings({ ...settings, fileName: event.target.value })}
            />
          </label>
          {marked.marked ? (
            <fieldset className="export-range" data-testid="export-range">
              <legend>Range</legend>
              <label>
                <input
                  type="radio"
                  name="export-range"
                  checked={rangeMode === 'inout'}
                  onChange={() => setRangeMode('inout')}
                />
                In/Out range
              </label>
              <label>
                <input
                  type="radio"
                  name="export-range"
                  checked={rangeMode === 'full'}
                  onChange={() => setRangeMode('full')}
                />
                Full timeline
              </label>
            </fieldset>
          ) : null}
          <p className="export-range-label" data-testid="export-range-label">
            {describeExportRange(activeRange)}
          </p>
          <label className="field" htmlFor="export-target-size">
            Target file size
            <select
              id="export-target-size"
              name="export-target-size"
              data-testid="export-target-size"
              value={settings.targetSizeMb ?? ''}
              disabled={!bitrateControl}
              onChange={(event) => setSettings({
                ...settings,
                targetSizeMb: event.target.value ? Number(event.target.value) : null,
              })}
            >
              <option value="">Quality preset</option>
              {TARGET_SIZE_PRESETS_MB.map((sizeMb) => (
                <option key={sizeMb} value={sizeMb}>{sizeMb} MB</option>
              ))}
            </select>
          </label>
          {!bitrateControl ? (
            <p className="hint">Target file size needs an encoder that can control bitrate. Quality presets still work.</p>
          ) : null}
          {targetPlan?.warning ? (
            <p className="export-estimate" data-testid="export-target-warning">{targetPlan.warning}</p>
          ) : null}
          <label className="field" htmlFor="export-smart">
            <input
              id="export-smart"
              name="export-smart"
              data-testid="export-smart"
              type="checkbox"
              checked={settings.smartExport}
              onChange={(event) => setSettings({ ...settings, smartExport: event.target.checked })}
            />
            Smart export
          </label>
          {smartPlan ? (
            <p className="export-estimate" data-testid="export-smart-plan">{smartPlan.message}</p>
          ) : (
            <p className="hint">Smart export copies unchanged video and re-encodes only the edited parts.</p>
          )}
          <fieldset className="export-range" data-testid="export-targets">
            <legend>Also export</legend>
            {DEFAULT_EXPORT_TARGETS.map((target) => (
              <label key={target.id}>
                <input
                  type="checkbox"
                  name={`export-target-${target.id}`}
                  checked={settings.extraTargets.includes(target.id)}
                  onChange={(event) => {
                    const extraTargets = event.target.checked
                      ? [...settings.extraTargets, target.id]
                      : settings.extraTargets.filter((id) => id !== target.id)
                    setSettings({ ...settings, extraTargets })
                  }}
                />
                {target.label}
              </label>
            ))}
          </fieldset>
          <p className="export-estimate" data-testid="export-estimate">
            {size.width}×{size.height} · about {formatByteSize(targetPlan?.estimatedBytes ?? estimate)}
          </p>
          <div className="export-dialog-actions">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" data-testid="export-dialog-submit" disabled={Boolean(targetPlan?.impossible)}>Export</button>
          </div>
        </form>
      </div>
    </div>
  )
}
