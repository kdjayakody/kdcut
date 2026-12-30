import { useState } from 'react'
import { DEFAULT_BIN_VIEW, type BinKind, type BinSort, binAssets, isNarrowed, loadBinView, saveBinView } from '../lib/mediaBinView'
import { mediaSearchEscapeAction } from '../lib/shortcuts'
import { formatDuration } from '../lib/time'
import { useFileDrop } from '../lib/useFileDrop'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'
import { Icon } from './Icon'
import { ImportButton } from './ImportButton'
import { MediaName } from './MediaName'
import { OverlayLibrary } from './OverlayLibrary'

interface MediaBinProps {
  onSampleLoaded?: () => void
  onClose?: () => void
  searchRef?: React.RefObject<HTMLInputElement | null>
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
  return (
    <div className="asset-thumb" data-kind={asset.kind}>
      <Icon name={asset.kind} />
      {asset.kind === 'image' ? <img src={asset.objectUrl} alt="" /> : null}
      {asset.kind === 'video' ? (
        <video src={asset.objectUrl} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" />
      ) : null}
    </div>
  )
}

export function MediaBin({ onSampleLoaded, onClose, searchRef }: MediaBinProps = {}) {
  const assets = useProjectStore((state) => state.assets)
  const clips = useProjectStore((state) => state.clips)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const insertAsset = useProjectStore((state) => state.insertAsset)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const { dragging, dropHandlers } = useFileDrop()
  // Kept in local settings, so the bin opens the way it was left.
  const [view, setView] = useState(loadBinView)
  const change = (next: Partial<typeof view>) => {
    const moved = { ...view, ...next }
    setView(moved)
    saveBinView(moved)
  }
  const shown = binAssets(assets, view)

  return (
    <aside className={`panel media-bin ${dragging ? 'drop-active' : ''}`} {...dropHandlers}>
      <div className="panel-title">
        <h2>Media</h2>
        {onClose ? (
          <button type="button" className="btn btn-quiet btn-icon" aria-label="Close media" onClick={onClose}>
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      <div className="media-actions">
        <ImportButton className="btn">
          <Icon name="import" />
          Import files
        </ImportButton>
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
          Load sample project
        </button>
      </div>
      {assets.length > 0 ? (
        <div className="media-find">
          <label className="sr-only" htmlFor="media-search">Search media</label>
          <input
            ref={searchRef}
            id="media-search"
            name="media-search"
            type="search"
            className="input"
            aria-label="Search media"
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
              // (the sheet closes first: the focus must not land behind it)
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
        </div>
      ) : null}
      <OverlayLibrary />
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
          shown.map((asset) => (
            <div className="asset-card" key={asset.id}>
              <AssetThumb asset={asset} />
              <div className="asset-info">
                <MediaName name={asset.name} />
                <div className="asset-meta">
                  {KIND_NAMES[asset.kind]}
                  {asset.kind === 'image' ? '' : `, ${formatDuration(asset.duration)}`}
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
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
