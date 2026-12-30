/// <reference lib="webworker" />

export interface SpeechRequest {
  id: number
  type: 'transcribe'
  samples: Float32Array
  sampleRate: number
  language: string
}

export type SpeechResponse =
  | { id: number; type: 'progress'; message: string }
  | { id: number; type: 'done'; text: string; words: Array<{ text: string; start: number; end: number }> }
  | { id: number; type: 'error'; message: string }

self.onmessage = (event: MessageEvent<SpeechRequest>) => {
  const message = event.data
  if (message.type !== 'transcribe') return
  void (async () => {
    try {
      const progress = (text: string) => {
        const response: SpeechResponse = { id: message.id, type: 'progress', message: text }
        self.postMessage(response)
      }
      progress('Loading the offline speech model…')
      const { env, pipeline } = await import('@huggingface/transformers')
      env.allowLocalModels = false
      env.useBrowserCache = true
      const transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', { dtype: 'q8' })
      progress('Transcribing on this device…')
      const language = message.language === 'auto' ? undefined : message.language
      const output = await transcriber(message.samples, {
        return_timestamps: 'word',
        chunk_length_s: 30,
        stride_length_s: 5,
        ...(language ? { language, task: 'transcribe' } : {}),
      }) as { text: string; chunks?: Array<{ text: string; timestamp: [number, number] }> }
      const words = (output.chunks ?? []).map((chunk) => ({
        text: chunk.text.trim(),
        start: chunk.timestamp[0] ?? 0,
        end: chunk.timestamp[1] ?? 0,
      })).filter((word) => word.text)
      const response: SpeechResponse = { id: message.id, type: 'done', text: output.text, words }
      self.postMessage(response)
    } catch (error) {
      const response: SpeechResponse = {
        id: message.id,
        type: 'error',
        message: error instanceof Error ? error.message : 'Captioning failed',
      }
      self.postMessage(response)
    }
  })()
}
