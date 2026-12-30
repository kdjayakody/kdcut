import { fftRadix2, hann } from './fft'

export type VocalStemKind = 'voice' | 'music'

const FFT_SIZE = 1024
const HOP = 256

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function mixMono(left: Float32Array, right: Float32Array): Float32Array {
  const out = new Float32Array(left.length)
  for (let i = 0; i < left.length; i += 1) out[i] = 0.5 * (left[i] + (right[i] ?? left[i]))
  return out
}

/**
 * Classical vocal isolation using a repeating-background spectrogram model.
 * Music that repeats across time is treated as accompaniment; the residual is voice.
 * No neural weights are used.
 */
export function isolateVocals(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kind: VocalStemKind,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): { left: Float32Array; right: Float32Array } {
  const mono = mixMono(left, right)
  const window = hann(FFT_SIZE)
  const frames = Math.max(1, Math.ceil((mono.length - FFT_SIZE) / HOP) + 1)
  const bins = FFT_SIZE / 2 + 1
  const mag: Float64Array[] = []
  const phaseRe: Float64Array[] = []
  const phaseIm: Float64Array[] = []

  for (let frame = 0; frame < frames; frame += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const re = new Float64Array(FFT_SIZE)
    const im = new Float64Array(FFT_SIZE)
    const offset = frame * HOP
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const sample = offset + i < mono.length ? mono[offset + i] : 0
      re[i] = sample * window[i]
    }
    fftRadix2(re, im, false)
    const frameMag = new Float64Array(bins)
    const frameRe = new Float64Array(bins)
    const frameIm = new Float64Array(bins)
    for (let bin = 0; bin < bins; bin += 1) {
      frameRe[bin] = re[bin]
      frameIm[bin] = im[bin]
      frameMag[bin] = Math.hypot(re[bin], im[bin])
    }
    mag.push(frameMag)
    phaseRe.push(frameRe)
    phaseIm.push(frameIm)
    if (frame % 16 === 0) onProgress?.(frame / frames * 0.7)
  }

  const bg = Array.from({ length: bins }, () => new Float64Array(frames))
  const radius = Math.max(4, Math.round((0.35 * sampleRate) / HOP))
  for (let bin = 0; bin < bins; bin += 1) {
    for (let frame = 0; frame < frames; frame += 1) {
      const start = Math.max(0, frame - radius)
      const end = Math.min(frames, frame + radius + 1)
      const slice: number[] = []
      for (let i = start; i < end; i += 1) slice.push(mag[i][bin])
      bg[bin][frame] = median(slice)
    }
  }

  const voice = new Float32Array(mono.length)
  const music = new Float32Array(mono.length)
  const voiceNorm = new Float32Array(mono.length)
  const musicNorm = new Float32Array(mono.length)

  for (let frame = 0; frame < frames; frame += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const vRe = new Float64Array(FFT_SIZE)
    const vIm = new Float64Array(FFT_SIZE)
    const mRe = new Float64Array(FFT_SIZE)
    const mIm = new Float64Array(FFT_SIZE)
    for (let bin = 0; bin < bins; bin += 1) {
      const magnitude = mag[frame][bin]
      const background = bg[bin][frame]
      const voiceMask = magnitude <= 1e-9 ? 0 : Math.max(0, Math.min(1, 1 - background / (magnitude + 1e-9)))
      const musicMask = 1 - voiceMask
      vRe[bin] = phaseRe[frame][bin] * voiceMask
      vIm[bin] = phaseIm[frame][bin] * voiceMask
      mRe[bin] = phaseRe[frame][bin] * musicMask
      mIm[bin] = phaseIm[frame][bin] * musicMask
      if (bin > 0 && bin < FFT_SIZE / 2) {
        vRe[FFT_SIZE - bin] = vRe[bin]
        vIm[FFT_SIZE - bin] = -vIm[bin]
        mRe[FFT_SIZE - bin] = mRe[bin]
        mIm[FFT_SIZE - bin] = -mIm[bin]
      }
    }
    fftRadix2(vRe, vIm, true)
    fftRadix2(mRe, mIm, true)
    const offset = frame * HOP
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const index = offset + i
      if (index >= mono.length) break
      const w = window[i]
      voice[index] += vRe[i] * w
      music[index] += mRe[i] * w
      voiceNorm[index] += w * w
      musicNorm[index] += w * w
    }
    if (frame % 16 === 0) onProgress?.(0.7 + (frame / frames) * 0.3)
  }

  const chosen = kind === 'voice' ? voice : music
  const norm = kind === 'voice' ? voiceNorm : musicNorm
  const outL = new Float32Array(left.length)
  const outR = new Float32Array(left.length)
  for (let i = 0; i < left.length; i += 1) {
    const sample = chosen[i] / Math.max(1e-6, norm[i])
    const mid = 0.5 * (left[i] + (right[i] ?? left[i]))
    const scale = Math.abs(mid) > 1e-6 ? sample / mid : 1
    const limited = Math.max(-4, Math.min(4, scale))
    if (kind === 'voice') {
      outL[i] = sample
      outR[i] = sample
    } else {
      outL[i] = left[i] * (0.35 + 0.65 * Math.abs(limited))
      outR[i] = (right[i] ?? left[i]) * (0.35 + 0.65 * Math.abs(limited))
      const voiceSample = voice[i] / Math.max(1e-6, voiceNorm[i])
      outL[i] -= voiceSample * 0.85
      outR[i] -= voiceSample * 0.85
    }
  }
  onProgress?.(1)
  return { left: outL, right: outR }
}

export function encodeStereoWav(left: Float32Array, right: Float32Array, sampleRate: number): Blob {
  const frames = left.length
  const dataSize = frames * 4
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, dataSize, true)
  let offset = 44
  for (let i = 0; i < frames; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i]))
    const r = Math.max(-1, Math.min(1, right[i] ?? left[i]))
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true)
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true)
    offset += 4
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

export function bandEnergy(samples: Float32Array, sampleRate: number, freq: number): number {
  const n = samples.length
  let re = 0
  let im = 0
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * freq * i) / sampleRate
    re += samples[i] * Math.cos(angle)
    im -= samples[i] * Math.sin(angle)
  }
  return Math.hypot(re, im) / n
}
