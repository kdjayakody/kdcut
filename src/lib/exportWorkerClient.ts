import type { ExportWorkerRequest, ExportWorkerResponse } from '../workers/exportWorker'
import { exportTimelineWebCodecs, type WebCodecsExportOptions } from './webcodecsExport'

let nextId = 1

export function canUseExportWorker(): boolean {
  // Audio mixing uses OfflineAudioContext, which dedicated workers do not expose,
  // so the worker export fails and the main thread repeats the whole export.
  return false
}

export async function runExportInWorker(
  options: WebCodecsExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  if (!canUseExportWorker()) {
    return exportTimelineWebCodecs(options)
  }

  const worker = new Worker(new URL('../workers/exportWorker.ts', import.meta.url), { type: 'module' })
  const id = nextId
  nextId += 1

  try {
    return await new Promise<{ blob: Blob; filename: string }>((resolve, reject) => {
      const onAbort = () => {
        worker.postMessage({ id, type: 'cancel' })
      }
      options.signal?.addEventListener('abort', onAbort)
      worker.onmessage = (event: MessageEvent<ExportWorkerResponse>) => {
        const message = event.data
        if (message.id !== id) return
        if (message.type === 'progress') {
          options.onProgress(message.progress)
          return
        }
        options.signal?.removeEventListener('abort', onAbort)
        if (message.type === 'done') resolve({ blob: message.blob, filename: message.filename })
        else reject(new Error(message.message))
      }
      worker.onerror = () => {
        options.signal?.removeEventListener('abort', onAbort)
        reject(new Error('Export worker failed'))
      }
      const request: ExportWorkerRequest = {
        id,
        type: 'export',
        options: {
          clips: options.clips,
          assets: options.assets,
          tracks: options.tracks,
          transitions: options.transitions,
          transparent: options.transparent,
          width: options.width,
          height: options.height,
          duration: options.duration,
          startTime: options.startTime,
          frameRate: options.frameRate,
          volume: options.volume,
          muted: options.muted,
          container: options.container,
          videoBitsPerSecond: options.videoBitsPerSecond,
          fileName: options.fileName,
        },
      }
      worker.postMessage(request)
    })
  } finally {
    worker.terminate()
  }
}
