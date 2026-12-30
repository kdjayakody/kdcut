import { useMemo, useState } from 'react'
import { DEFAULT_BIN_VIEW, type BinKind, type BinSort, binAssets, isNarrowed, loadBinView, saveBinView } from '../lib/mediaBinView'
import { mediaSearchEscapeAction } from '../lib/shortcuts'
import { formatDuration } from '../lib/time'
import { useFileDrop } from '../lib/useFileDrop'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'
import { Icon } from './Icon'
import { ImportButton } from './ImportButton'
import { MediaName } from './MediaName'
import { SourceMonitor } from './SourceMonitor'
import { StoragePanel } from './StoragePanel'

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
      {asset.kind === 'image' && asset.objectUrl ? <img src={asset.objectUrl} alt="" /> : null}
      {asset.kind === 'video' && asset.objectUrl ? (
        <video src={asset.objectUrl} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" />
      ) : null}
    </div>
  )
}

export function MediaBin({ onSampleLoaded, onClose, searchRef }: MediaBinProps = {}) {
  const assets = useProjectStore((state) => state.assets)
  const folders = useProjectStore((state) => state.folders)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const addSelectedAssets = useProjectStore((state) => state.addSelectedAssets)
  const insertAsset = useProjectStore((state) => state.insertAsset)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const createFolder = useProjectStore((state) => state.createFolder)
  const renameFolder = useProjectStore((state) => state.renameFolder)
  const deleteFolder = useProjectStore((state) => state.deleteFolder)
  const moveAssetToFolder = useProjectStore((state) => state.moveAssetToFolder)
  const relinkAsset = useProjectStore((state) => state.relinkAsset)
  const relinkFromFolder = useProjectStore((state) => state.relinkFromFolder)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const { dragging, dropHandlers } = useFileDrop()
  const [view, setView] = useState(loadBinView)
  const [folderId, setFolderId] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string | null>(null)
  const [checkMode, setCheckMode] = useState(false)
  const [preview, setPreview] = useState<MediaAsset | null>(null)
  const change = (next: Partial<typeof view>) => {
    const moved = { ...view, ...next }
    setView(moved)
    saveBinView(moved)
  }
  const inFolder = useMemo(
    () => assets.filter((asset) => (folderId ? asset.folderId === folderId : !asset.folderId || view.query.trim() !== '')),
    [assets, folderId, view.query],
  )
  const shown = binAssets(inFolder, view)

  const toggleSelect = (asset: MediaAsset, event: React.MouseEvent | React.KeyboardEvent) => {
    const shift = 'shiftKey' in event && event.shiftKey
    const toggle = ('metaKey' in event && event.metaKey) || ('ctrlKey' in event && event.ctrlKey) || checkMode
    if (shift && anchor) {
      const ids = shown.map((item) => item.id)
      const from = ids.indexOf(anchor)
      const to = ids.indexOf(asset.id)
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from]
        setSelected(ids.slice(start, end + 1))
        return
      }
    }
    if (toggle) {
      setSelected((current) => current.includes(asset.id) ? current.filter((id) => id !== asset.id) : [...current, asset.id])
      setAnchor(asset.id)
      return
    }
    setSelected([asset.id])
    setAnchor(asset.id)
  }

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
            void loadSampleProject().then(() => onSampleLoaded?.())
          }}
          disabled={Boolean(busyLabel)}
        >
          Load sample project
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => createFolder(window.prompt('Folder name') || 'Folder')}>
          New folder
        </button>
        <button type="button" className="btn btn-quiet" aria-pressed={checkMode} onClick={() => setCheckMode((value) => !value)}>
          Select
        </button>
      </div>
      <div className="folder-row">
        <button type="button" className="btn btn-quiet" aria-pressed={folderId === null} onClick={() => setFolderId(null)}>All media</button>
        {folders.map((folder) => (
          <span key={folder.id} className="folder-chip">
            <button type="button" className="btn btn-quiet" aria-pressed={folderId === folder.id} onClick={() => setFolderId(folder.id)}>
              {folder.name}
            </button>
            <button type="button" className="btn btn-quiet" aria-label={`Rename ${folder.name}`} onClick={() => renameFolder(folder.id, window.prompt('Folder name', folder.name) || folder.name)}>Rename</button>
            <button type="button" className="btn btn-quiet" aria-label={`Delete ${folder.name}`} onClick={() => deleteFolder(folder.id)}>Delete</button>
          </span>
        ))}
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
      {selected.length > 0 ? (
        <div className="media-select-bar">
          <button type="button" className="btn btn-primary" data-testid="add-selected" onClick={() => addSelectedAssets(selected)}>
            Add selected
          </button>
          <button type="button" className="btn" onClick={() => addSelectedAssets(selected, true)}>
            Add at playhead
          </button>
        </div>
      ) : null}
      {assets.some((asset) => asset.offline) ? (
        <button type="button" className="btn" onClick={() => void relinkFromFolder()}>Relink from folder…</button>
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
            const folder = folders.find((item) => item.id === asset.folderId)
            const isSelected = selected.includes(asset.id)
            return (
              <div
                className={`asset-card ${isSelected ? 'selected' : ''}`}
                key={asset.id}
                aria-selected={isSelected}
                onClick={(event) => toggleSelect(asset, event)}
                onDoubleClick={() => setPreview(asset)}
                onDragOver={(event) => event.preventDefault()}
              >
                {checkMode ? (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    aria-label={`Select ${asset.name}`}
                    onChange={() => toggleSelect(asset, { shiftKey: false, metaKey: true, ctrlKey: true } as React.MouseEvent)}
                  />
                ) : null}
                <AssetThumb asset={asset} />
                <div className="asset-info">
                  <MediaName name={asset.name} />
                  <div className="asset-meta">
                    {KIND_NAMES[asset.kind]}
                    {asset.kind === 'image' ? '' : `, ${formatDuration(asset.duration)}`}
                    {folder && view.query ? ` · ${folder.name}` : ''}
                    {asset.offline ? ' · Media offline' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet btn-icon"
                  aria-label={`Add ${asset.name} to timeline`}
                  title="Add to timeline"
                  onClick={(event) => {
                    event.stopPropagation()
                    addAssetToTimeline(asset.id)
                  }}
                >
                  <Icon name="plus" />
                </button>
                <div className="asset-edit-actions">
                  <button type="button" className="btn btn-quiet" data-testid={`insert-${asset.id}`} onClick={(event) => { event.stopPropagation(); insertAsset(asset.id, 'insert') }}>Insert</button>
                  <button type="button" className="btn btn-quiet" data-testid={`overwrite-${asset.id}`} onClick={(event) => { event.stopPropagation(); insertAsset(asset.id, 'overwrite') }}>Overwrite</button>
                  <button type="button" className="btn btn-quiet" data-testid={`append-${asset.id}`} onClick={(event) => { event.stopPropagation(); insertAsset(asset.id, 'append') }}>Append</button>
                  <button type="button" className="btn btn-quiet" onClick={(event) => { event.stopPropagation(); setPreview(asset) }}>Preview</button>
                  {folders.length > 0 ? (
                    <select
                      aria-label={`Move ${asset.name} to folder`}
                      value={asset.folderId ?? ''}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => moveAssetToFolder(asset.id, event.target.value || null)}
                    >
                      <option value="">Root</option>
                      {folders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  ) : null}
                  {asset.offline ? (
                    <label className="btn btn-quiet">
                      Relink media
                      <input
                        type="file"
                        hidden
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          if (file) void relinkAsset(asset.id, file)
                          event.target.value = ''
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>
      <StoragePanel />
      {preview ? <SourceMonitor asset={preview} onClose={() => setPreview(null)} /> : null}
    </aside>
  )
}
