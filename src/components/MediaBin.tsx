import { useEffect, useState } from 'react'
import { DEFAULT_BIN_VIEW, type BinKind, type BinSort, type BinUsage, binAssets, isNarrowed, loadBinView, saveBinView } from '../lib/mediaBinView'
import { assetUsageCounts } from '../lib/assetUsage'
import { CLIP_LABELS } from '../lib/labels'
import { pickMediaFolder, splitSupportedFiles } from '../lib/folderImport'
import { t, type Locale } from '../lib/i18n'
import { mediaSearchEscapeAction } from '../lib/shortcuts'
import { formatDuration } from '../lib/time'
import { cachedThumbnail, requestThumbnail } from '../lib/thumbnails'
import { useFileDrop } from '../lib/useFileDrop'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'
import { Icon } from './Icon'
import { ImportButton } from './ImportButton'
import { MediaName } from './MediaName'

interface MediaBinProps {
  onSampleLoaded?: () => void
  onClose?: () => void
  searchRef?: React.RefObject<HTMLInputElement | null>
  locale?: Locale
}

const KIND_NAMES = { video: 'Video', audio: 'Audio', image: 'Image' } as const

const SORT_NAMES: Record<BinSort, string> = {
  added: 'Date imported',
  name: 'Name',
  duration: 'Duration',
  kind: 'Type',
}

const KIND_CHIPS: { kind: BinKind; label: string }[] = [
  { kind: 'all', label: 'All' },
  { kind: 'video', label: 'Video' },
  { kind: 'audio', label: 'Audio' },
  { kind: 'image', label: 'Images' },
]

function AssetThumb({ asset }: { asset: MediaAsset }) {
  const [thumb, setThumb] = useState(cachedThumbnail(asset.id) ?? null)
  useEffect(() => {
    let cancelled = false
    void requestThumbnail(asset).then((url) => {
      if (!cancelled && url) setThumb(url)
    })
    return () => {
      cancelled = true
    }
  }, [asset])
  return (
    <div className="asset-thumb" data-kind={asset.kind}>
      <Icon name={asset.kind} />
      {thumb ? <img src={thumb} alt="" /> : null}
      {!thumb && asset.kind === 'image' ? <img src={asset.objectUrl} alt="" /> : null}
    </div>
  )
}

export function MediaBin({ onSampleLoaded, onClose, searchRef, locale = 'en' }: MediaBinProps = {}) {
  const assets = useProjectStore((state) => state.assets)
  const clips = useProjectStore((state) => state.clips)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const insertAsset = useProjectStore((state) => state.insertAsset)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const importFiles = useProjectStore((state) => state.importFiles)
  const setAssetLabelColor = useProjectStore((state) => state.setAssetLabelColor)
  const removeAsset = useProjectStore((state) => state.removeAsset)
  const removeUnusedAssets = useProjectStore((state) => state.removeUnusedAssets)
  const selectAssetClips = useProjectStore((state) => state.selectAssetClips)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const { dragging, dropHandlers } = useFileDrop()
  const [view, setView] = useState(loadBinView)
  const usage = assetUsageCounts(clips)
  const change = (next: Partial<typeof view>) => {
    const moved = { ...view, ...next }
    setView(moved)
    saveBinView(moved)
  }
  const shown = binAssets(assets, view, clips)

  const importFolder = async () => {
    const picked = await pickMediaFolder()
    if (picked) {
      await importFiles(picked.files, { skipped: picked.skipped })
      return
    }
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.setAttribute('webkitdirectory', '')
    input.onchange = () => {
      if (!input.files) return
      const split = splitSupportedFiles(Array.from(input.files))
      void importFiles(split.files, { skipped: split.skipped })
    }
    input.click()
  }

  return (
    <aside className={`panel media-bin ${dragging ? 'drop-active' : ''}`} {...dropHandlers}>
      <div className="panel-title">
        <h2>{t(locale, 'media')}</h2>
        {onClose ? (
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Close media" onClick={onClose}>
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      <div className="media-actions">
        <ImportButton className="btn">
          <Icon name="import" />
          {t(locale, 'importFiles')}
        </ImportButton>
        <button type="button" className="btn btn-quiet" data-testid="import-folder" disabled={Boolean(busyLabel)} onClick={() => void importFolder()}>
          {t(locale, 'importFolder')}
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          data-testid="load-sample"
          onClick={() => {
            if (
              (assets.length > 0 || clips.length > 0) &&
              !window.confirm(
                'Replace your current project with the sample project? Your current timeline and local media will be cleared.',
              )
            ) {
              return
            }
            void loadSampleProject().then(() => onSampleLoaded?.())
          }}
          disabled={Boolean(busyLabel)}
        >
          {t(locale, 'loadSample')}
        </button>
      </div>
      {assets.length > 0 ? (
        <div className="media-find">
          <label className="sr-only" htmlFor="media-search">{t(locale, 'searchMedia')}</label>
          <input
            ref={searchRef}
            id="media-search"
            name="media-search"
            type="search"
            className="input"
            aria-label={t(locale, 'searchMedia')}
            placeholder="Search by name"
            value={view.query}
            onChange={(event) => change({ query: event.target.value })}
            onKeyDown={(event) => {
              const action = mediaSearchEscapeAction(event.key, view.query, Boolean(onClose))
              if (action === 'none') return
              event.preventDefault()
              event.stopPropagation()
              if (action === 'clear') {
                change({ query: '' })
                return
              }
              if (action === 'close') onClose?.()
              ;(document.querySelector('[data-testid="timeline-scroll"]') as HTMLElement | null)?.focus()
            }}
          />
          <label className="media-sort" htmlFor="media-sort">
            <span className="sr-only">Sort media</span>
            <select
              id="media-sort"
              name="media-sort"
              className="input"
              aria-label="Sort media"
              value={view.sort}
              onChange={(event) => change({ sort: event.target.value as BinSort })}
            >
              {(Object.keys(SORT_NAMES) as BinSort[]).map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_NAMES[sort]}
                </option>
              ))}
            </select>
          </label>
          <label className="media-sort" htmlFor="media-usage">
            <span className="sr-only">Filter by usage</span>
            <select
              id="media-usage"
              name="media-usage"
              className="input"
              aria-label="Filter by usage"
              value={view.usage}
              onChange={(event) => change({ usage: event.target.value as BinUsage })}
            >
              <option value="all">All files</option>
              <option value="used">{t(locale, 'usedMedia')}</option>
              <option value="unused">{t(locale, 'unusedMedia')}</option>
            </select>
          </label>
          <label className="media-sort" htmlFor="media-label">
            <span className="sr-only">Filter by label</span>
            <select
              id="media-label"
              name="media-label"
              className="input"
              aria-label="Filter by label"
              value={view.label}
              onChange={(event) => change({ label: event.target.value })}
            >
              <option value="all">All labels</option>
              <option value="none">No label</option>
              {CLIP_LABELS.map((label) => (
                <option key={label.id} value={label.hex}>{label.name}</option>
              ))}
            </select>
          </label>
          <div className="media-kinds" role="group" aria-label="Filter by type">
            {KIND_CHIPS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                className="btn btn-quiet"
                aria-pressed={view.kind === kind}
                onClick={() => change({ kind })}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-quiet" data-testid="remove-unused-media" onClick={() => void removeUnusedAssets()}>
            {t(locale, 'removeUnused')}
          </button>
        </div>
      ) : null}
      <div className="asset-list">
        {assets.length === 0 ? (
          <p className="hint">Video, audio and images you import appear here. You can also drop files onto this panel.</p>
        ) : shown.length === 0 ? (
          <div className="hint">
            <p>No media matches what you are looking for.</p>
            {isNarrowed(view) ? (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => change({ ...DEFAULT_BIN_VIEW, sort: view.sort })}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          shown.map((asset) => {
            const used = usage.get(asset.id) ?? 0
            return (
              <div
                className="asset-card"
                key={asset.id}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData('application/x-kdcut-asset', asset.id)
                  event.dataTransfer.effectAllowed = 'copy'
                }}
              >
                <AssetThumb asset={asset} />
                <div className="asset-info">
                  <MediaName name={asset.name} />
                  <div className="asset-meta">
                    {asset.labelColor ? <span className="asset-label-dot" style={{ background: asset.labelColor }} /> : null}
                    {KIND_NAMES[asset.kind]}
                    {asset.kind === 'image' ? '' : `, ${formatDuration(asset.duration)}`}
                    {used > 0 ? ` · Used ${used}×` : ' · Unused'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet btn-icon"
                  aria-label={`Add ${asset.name} to timeline`}
                  title="Add to timeline"
                  onClick={() => addAssetToTimeline(asset.id)}
                >
                  <Icon name="plus" />
                </button>
                <div className="asset-edit-actions">
                  <button type="button" className="btn btn-quiet" data-testid={`insert-${asset.id}`} onClick={() => insertAsset(asset.id, 'insert')}>Insert</button>
                  <button type="button" className="btn btn-quiet" data-testid={`overwrite-${asset.id}`} onClick={() => insertAsset(asset.id, 'overwrite')}>Overwrite</button>
                  <button type="button" className="btn btn-quiet" data-testid={`append-${asset.id}`} onClick={() => insertAsset(asset.id, 'append')}>Append</button>
                </div>
                <details className="asset-extra-actions">
                  <summary className="btn btn-quiet">More</summary>
                  <button type="button" className="btn btn-quiet" data-testid={`select-clips-${asset.id}`} onClick={() => selectAssetClips(asset.id)}>Select clips</button>
                  <label className="sr-only" htmlFor={`asset-label-${asset.id}`}>Label {asset.name}</label>
                  <select
                    id={`asset-label-${asset.id}`}
                    name={`asset-label-${asset.id}`}
                    className="input"
                    aria-label={`Label ${asset.name}`}
                    value={asset.labelColor ?? ''}
                    onChange={(event) => setAssetLabelColor(asset.id, event.target.value || null)}
                  >
                    <option value="">No label</option>
                    {CLIP_LABELS.map((label) => (
                      <option key={label.id} value={label.hex}>{label.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    data-testid={`remove-${asset.id}`}
                    onClick={() => {
                      if (used > 0) {
                        const removeClips = window.confirm(`${asset.name} is used by ${used} clip${used === 1 ? '' : 's'}. Remove the file and those clips?`)
                        if (!removeClips) return
                        void removeAsset(asset.id, true)
                        return
                      }
                      if (!window.confirm(`Remove ${asset.name} from the Media Bin?`)) return
                      void removeAsset(asset.id, false)
                    }}
                  >
                    Remove
                  </button>
                </details>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
