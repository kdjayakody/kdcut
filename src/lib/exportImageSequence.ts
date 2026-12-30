import { downloadBlob } from './exportTimeline'
import { frameFileName, renderTimelineFrames, type RenderFramesOptions } from './renderFrames'
import { buildStoreZip } from './zipStore'

async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result)
      else reject(new Error('Could not encode PNG frame'))
    }, 'image/png')
  })
  return new Uint8Array(await blob.arrayBuffer())
}

export async function exportPngSequence(
  options: RenderFramesOptions & { filePrefix: string },
): Promise<{ blob: Blob; filename: string; frameCount: number }> {
  const entries: Array<{ name: string; data: Uint8Array }> = []
  const frameCount = await renderTimelineFrames(options, async (canvas, index) => {
    entries.push({
      name: frameFileName(options.filePrefix, index, 'png'),
      data: await canvasPng(canvas),
    })
  })
  const blob = buildStoreZip(entries)
  return { blob, filename: `${options.filePrefix}-png-sequence.zip`, frameCount }
}

export async function downloadPngSequence(
  options: RenderFramesOptions & { filePrefix: string },
): Promise<{ filename: string; frameCount: number }> {
  const result = await exportPngSequence(options)
  downloadBlob(result.blob, result.filename)
  return { filename: result.filename, frameCount: result.frameCount }
}
