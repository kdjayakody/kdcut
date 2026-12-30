/// <reference lib="webworker" />
import { exportTimelineWebCodecs, type WebCodecsExportOptions } from '../lib/webcodecsExport'

export interface ExportWorkerRequest {
  id: number
  type: 'export'
  options: Omit<WebCodecsExportOptions, 'onProgress' | 'signal'>
}

export type ExportWorkerResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'done'; blob: Blob; filename: string }
  | { id: number; type: 'error'; message: string }

const cancelled = new Set<number>()

self.onmessage = (event: MessageEvent<ExportWorkerRequest | { id: number; type: 'cancel' }>) => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelled.add(message.id)
    return
  }
  if (message.type !== 'export') return
  const controller = new AbortController()
  const watch = setInterval(() => {
    if (cancelled.has(message.id)) controller.abort()
  }, 50)

  void exportTimelineWebCodecs({
    ...message.options,
    signal: controller.signal,
    onProgress: (progress) => {
      const response: ExportWorkerResponse = { id: message.id, type: 'progress', progress }
      self.postMessage(response)
    },
  }).then((result) => {
    const response: ExportWorkerResponse = { id: message.id, type: 'done', blob: result.blob, filename: result.filename }
    self.postMessage(response)
  }).catch((error: unknown) => {
    const response: ExportWorkerResponse = {
      id: message.id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Export failed',
    }
    self.postMessage(response)
  }).finally(() => {
    clearInterval(watch)
    cancelled.delete(message.id)
  })
}
