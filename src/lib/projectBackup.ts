import { downloadBlob } from './exportTimeline'
import { loadProjectSnapshot } from './persist'
import { useProjectStore } from '../store/projectStore'

export function downloadProjectBackup(): void {
  const snapshot = loadProjectSnapshot() ?? {
    version: 1 as const,
    projectName: useProjectStore.getState().projectName,
    width: useProjectStore.getState().width,
    height: useProjectStore.getState().height,
    assets: useProjectStore.getState().assets.map(({ objectUrl: _url, ...asset }) => asset),
    clips: useProjectStore.getState().clips,
    tracks: useProjectStore.getState().tracks,
    markers: useProjectStore.getState().markers,
  }
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
  downloadBlob(blob, 'kdcut-project-backup.json')
}
