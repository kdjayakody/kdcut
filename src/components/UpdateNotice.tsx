import { useSyncExternalStore } from 'react'
import {
  applyAppUpdate,
  dismissAppUpdate,
  isAppUpdateReady,
  subscribeAppUpdate,
} from '../lib/pwaUpdate'

export function UpdateNotice() {
  const ready = useSyncExternalStore(subscribeAppUpdate, isAppUpdateReady, () => false)
  if (!ready) return null
  return (
    <div className="update-notice" role="status" data-testid="update-notice">
      <p>A new version of KDCut is available.</p>
      <div className="update-notice-actions">
        <button type="button" className="btn btn-primary" data-testid="update-reload" onClick={() => void applyAppUpdate()}>
          Reload
        </button>
        <button type="button" className="btn btn-quiet" data-testid="update-dismiss" onClick={dismissAppUpdate}>
          Later
        </button>
      </div>
    </div>
  )
}
