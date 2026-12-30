export interface TtsVoice {
  id: string
  name: string
  local: boolean
  lang: string
}

export function listDeviceVoices(): TtsVoice[] {
  if (typeof speechSynthesis === 'undefined') return []
  return speechSynthesis.getVoices().map((voice) => ({
    id: voice.voiceURI,
    name: voice.name,
    local: voice.localService,
    lang: voice.lang,
  }))
}

function writeString(view: DataView, offset: number, value: string) {
  for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i))
}

export function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const dataSize = samples.length * 2
  const output = new ArrayBuffer(44 + dataSize)
  const view = new DataView(output)
  writeString(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(view, 8, 'WAVE')
  writeString(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(view, 36, 'data')
  view.setUint32(40, dataSize, true)
  let offset = 44
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }
  return new Blob([output], { type: 'audio/wav' })
}

function vowelFormants(char: string): [number, number] {
  const lower = char.toLowerCase()
  if ('a\u00E0\u00E1\u00E2\u00E4\u0D85\u0D86\u0B85\u0B86'.includes(lower) || '\u0DCF\u0BBE'.includes(char)) return [730, 1090]
  if ('e\u00E9\u00E8\u00EA\u00EB\u0D91\u0D92\u0B8E\u0B8F'.includes(lower) || '\u0DD9\u0DDA\u0BC6\u0BC7'.includes(char)) return [530, 1840]
  if ('i\u00ED\u00EC\u00EE\u00EF\u0D89\u0D8A\u0B87\u0B88'.includes(lower) || '\u0DD2\u0DD3\u0BBF\u0BC0'.includes(char)) return [270, 2290]
  if ('o\u00F3\u00F2\u00F4\u00F6\u0D94\u0D95\u0B92\u0B93'.includes(lower) || '\u0DDC\u0DDD\u0BCA\u0BCB'.includes(char)) return [570, 840]
  if ('u\u00FA\u00F9\u00FB\u00FC\u0D8B\u0D8C\u0B89\u0B8A'.includes(lower) || '\u0DD4\u0DD6\u0BC1\u0BC2'.includes(char)) return [300, 870]
  return [500, 1500]
}

function isVowel(char: string): boolean {
  const code = char.codePointAt(0) ?? 0
  if ('aeiouAEIOU'.includes(char)) return true
  if (code >= 0x00c0 && code <= 0x00fc) return true
  if (code >= 0x0d85 && code <= 0x0d96) return true
  if (code >= 0x0dcf && code <= 0x0ddf) return true
  if (code >= 0x0b85 && code <= 0x0b94) return true
  if (code >= 0x0bbe && code <= 0x0bcd) return true
  return false
}

export function synthesizeSpeech(text: string, options: { speed?: number; pitch?: number; voice?: number } = {}): { samples: Float32Array; sampleRate: number } {
  const sampleRate = 22050
  const speed = Math.max(0.5, Math.min(2, options.speed ?? 1))
  const pitch = Math.max(0.6, Math.min(1.8, options.pitch ?? 1))
  const voice = options.voice ?? 0
  const baseF0 = (voice % 2 === 0 ? 120 : 190) * pitch
  const chars = [...text]
  const chunks: number[] = []
  for (const char of chars) {
    const dur = (isVowel(char) ? 0.12 : /\s/.test(char) ? 0.08 : 0.07) / speed
    const n = Math.max(1, Math.round(dur * sampleRate))
    const [f1, f2] = vowelFormants(char)
    for (let i = 0; i < n; i += 1) {
      const t = i / sampleRate
      const env = Math.min(1, i / 80) * Math.min(1, (n - i) / 80)
      if (/\s/.test(char)) {
        chunks.push(0)
        continue
      }
      if (isVowel(char)) {
        const source = Math.sin(2 * Math.PI * baseF0 * t)
        const sample = 0.35 * source
          + 0.18 * Math.sin(2 * Math.PI * f1 * t)
          + 0.1 * Math.sin(2 * Math.PI * f2 * t)
        chunks.push(sample * env)
      } else {
        const noise = ((i * 1103515245 + 12345) % 2147483648) / 2147483648 * 2 - 1
        chunks.push(noise * 0.12 * env)
      }
    }
  }
  return { samples: Float32Array.from(chunks), sampleRate }
}

const TTS_CACHE = 'kdcut-tts-v1'
const SPEAKER_URL = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin'

export async function synthesizeWithModel(
  text: string,
  options: { speed?: number; pitch?: number } = {},
): Promise<{ samples: Float32Array; sampleRate: number } | null> {
  try {
    const { env, pipeline } = await import('@huggingface/transformers')
    env.allowLocalModels = false
    env.useBrowserCache = true
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(TTS_CACHE)
      const cached = await cache.match(SPEAKER_URL)
      if (!cached && navigator.onLine === false) return null
    }
    const synth = await pipeline('text-to-speech', 'Xenova/speecht5_tts', { dtype: 'q8' })
    const output = await synth(text, { speaker_embeddings: SPEAKER_URL }) as { audio: Float32Array; sampling_rate: number }
    let samples = output.audio
    const speed = options.speed ?? 1
    if (speed !== 1) {
      const next = new Float32Array(Math.max(1, Math.round(samples.length / speed)))
      for (let i = 0; i < next.length; i += 1) {
        const src = i * speed
        const left = Math.floor(src)
        const frac = src - left
        next[i] = (samples[left] ?? 0) * (1 - frac) + (samples[left + 1] ?? 0) * frac
      }
      samples = next
    }
    return { samples, sampleRate: output.sampling_rate }
  } catch {
    return null
  }
}

export async function renderVoiceover(
  text: string,
  options: { speed?: number; pitch?: number; voice?: number; preferModel?: boolean } = {},
): Promise<Blob> {
  const latinOnly = /^[\u0020-\u024f\p{P}]+$/u.test(text)
  if (options.preferModel !== false && latinOnly) {
    const modeled = await synthesizeWithModel(text, options)
    if (modeled) return encodeMonoWav(modeled.samples, modeled.sampleRate)
  }
  const generated = synthesizeSpeech(text, options)
  return encodeMonoWav(generated.samples, generated.sampleRate)
}
