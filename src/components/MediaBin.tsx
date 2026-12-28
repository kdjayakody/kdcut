import { formatDuration } from '../lib/time'
import { useFileDrop } from '../lib/useFileDrop'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'
import { Icon } from './Icon'
import { ImportButton } from './ImportButton'

interface MediaBinProps {
  onSampleLoaded?: () => void
  onClose?: () => void
}

const KIND_NAMES = { video: 'Video', audio: 'Audio', image: 'Image' } as const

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

export function MediaBin({ onSampleLoaded, onClose }: MediaBinProps = {}) {
  const assets = useProjectStore((state) => state.assets)
  const clips = useProjectStore((state) => state.clips)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const loadSampleProject = useProjectStore((state) => state.loadSampleProject)
  const busyLabel = useProjectStore((state) => state.busyLabel)
  const { dragging, dropHandlers } = useFileDrop()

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
      <div className="asset-list">
        {assets.length === 0 ? (
          <p className="hint">Video, audio and images you import appear here. You can also drop files onto this panel.</p>
        ) : (
          assets.map((asset) => (
            <div className="asset-card" key={asset.id}>
              <AssetThumb asset={asset} />
              <div className="asset-info">
                <div className="asset-name" title={asset.name}>{asset.name}</div>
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
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
