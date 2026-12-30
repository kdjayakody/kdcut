import { useEffect, useState } from 'react'
import { assetUsageCount, unusedAssets } from '../lib/unusedMedia'
import { formatBytes, readStorageEstimate, type StorageEstimateView } from '../lib/storageQuota'
import { useProjectStore } from '../store/projectStore'

export function StoragePanel() {
  const assets = useProjectStore((state) => state.assets)
  const clips = useProjectStore((state) => state.clips)
  const removeUnusedMedia = useProjectStore((state) => state.removeUnusedMedia)
  const storageMode = useProjectStore((state) => state.storageMode)
  const [estimate, setEstimate] = useState<StorageEstimateView | null>(null)

  useEffect(() => {
    void readStorageEstimate().then(setEstimate)
  }, [assets])

  const unused = unusedAssets(assets, clips)

  return (
    <details className="storage-panel" data-testid="storage-panel">
      <summary>Storage</summary>
      {estimate?.supported ? (
        <p>
          {formatBytes(estimate.usage)} used of {formatBytes(estimate.quota)}
          {estimate.persisted ? ' · persistent storage on' : ' · persistent storage off'}
        </p>
      ) : (
        <p>Storage usage is not available in this browser.</p>
      )}
      <p>Project files: {storageMode === 'folder' ? 'folder on disk' : 'browser storage'}</p>
      <ul className="storage-list">
        {assets.map((asset) => (
          <li key={asset.id}>
            {asset.name} · {formatBytes(asset.size)} · {assetUsageCount(asset.id, clips) > 0 ? 'Used' : 'Unused'}
            {asset.offline ? ' · Media offline' : ''}
          </li>
        ))}
      </ul>
      <button type="button" className="btn" data-testid="remove-unused-media" onClick={() => void removeUnusedMedia()} disabled={unused.length === 0}>
        Remove unused media
      </button>
    </details>
  )
}
