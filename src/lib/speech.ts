import type { SpeechResponse } from '../workers/speechWorker'

export interface CaptionResult {
  text: string
  words: Array<{ text: string; start: number; end: number }>
}

async function decodeToMono16k(blob: Blob): Promise<{ samples: Float32Array; sampleRate: number }> {
  const ctx = new AudioContext()
  const buffer = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0))
  const targetRate = 16000
  const length = Math.max(1, Math.round(buffer.duration * targetRate))
  const offline = new OfflineAudioContext(1, length, targetRate)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  await ctx.close()
  return { samples: rendered.getChannelData(0).slice(), sampleRate: targetRate }
}

export async function transcribeBlob(
  blob: Blob,
  language: string,
  onProgress?: (message: string) => void,
): Promise<CaptionResult> {
  const audio = await decodeToMono16k(blob)
  const worker = new Worker(new URL('../workers/speechWorker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<CaptionResult>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<SpeechResponse>) => {
        if (event.data.type === 'progress') onProgress?.(event.data.message)
        if (event.data.type === 'done') resolve({ text: event.data.text, words: event.data.words })
        if (event.data.type === 'error') reject(new Error(event.data.message))
      }
      worker.onerror = () => reject(new Error('Caption worker failed'))
      worker.postMessage({ id: 1, type: 'transcribe', samples: audio.samples, sampleRate: audio.sampleRate, language })
    })
  } finally {
    worker.terminate()
  }
}

export async function clearSpeechModelCache(): Promise<void> {
  if (typeof caches === 'undefined') return
  const keys = await caches.keys()
  await Promise.all(keys.filter((key) => /transformers|whisper|onnx/i.test(key)).map((key) => caches.delete(key)))
}
