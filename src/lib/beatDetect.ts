export type BeatMarkerMode = 'beat' | 'bar' | 'onset'

export interface BeatAnalysis {
  tempo: number
  beats: number[]
  onsets: number[]
}

function envelope(samples: Float32Array, hop: number): Float32Array {
  const frames = Math.max(1, Math.floor(samples.length / hop))
  const env = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0
    const start = frame * hop
    const end = Math.min(samples.length, start + hop)
    for (let i = start; i < end; i += 1) sum += samples[i] * samples[i]
    env[frame] = Math.sqrt(sum / Math.max(1, end - start))
  }
  const flux = new Float32Array(frames)
  for (let i = 1; i < frames; i += 1) flux[i] = Math.max(0, env[i] - env[i - 1])
  return flux
}

function pickPeaks(flux: Float32Array, hop: number, sampleRate: number): number[] {
  const peaks: number[] = []
  const window = 8
  for (let i = 1; i < flux.length - 1; i += 1) {
    let mean = 0
    let count = 0
    for (let j = Math.max(0, i - window); j <= Math.min(flux.length - 1, i + window); j += 1) {
      mean += flux[j]
      count += 1
    }
    mean /= Math.max(1, count)
    if (flux[i] > flux[i - 1] && flux[i] >= flux[i + 1] && flux[i] > mean * 1.35 && flux[i] > 0.01) {
      peaks.push((i * hop) / sampleRate)
    }
  }
  return peaks
}

function estimateTempo(flux: Float32Array, hop: number, sampleRate: number): number {
  const minLag = Math.max(1, Math.round((60 / 180) * sampleRate / hop))
  const maxLag = Math.max(minLag + 1, Math.round((60 / 70) * sampleRate / hop))
  let bestLag = minLag
  let best = -Infinity
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0
    for (let i = lag; i < flux.length; i += 1) sum += flux[i] * flux[i - lag]
    if (sum > best) {
      best = sum
      bestLag = lag
    }
  }
  return (60 * sampleRate) / (bestLag * hop)
}

export function detectBeats(
  samples: Float32Array,
  sampleRate: number,
  mode: BeatMarkerMode = 'beat',
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): BeatAnalysis {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  const hop = 128
  const flux = envelope(samples, hop)
  onProgress?.(0.4)
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  const onsets = pickPeaks(flux, hop, sampleRate)
  if (samples.length > hop) {
    let startEnergy = 0
    for (let i = 0; i < hop; i += 1) startEnergy += samples[i] * samples[i]
    if (Math.sqrt(startEnergy / hop) > 0.02 && (onsets[0] === undefined || onsets[0] > 0.08)) {
      onsets.unshift(0)
    }
  }
  const tempo = estimateTempo(flux, hop, sampleRate)
  const period = 60 / Math.max(1, tempo)
  const duration = samples.length / sampleRate
  const beats: number[] = []
  const first = onsets[0] ?? 0
  for (let time = first; time < duration - 1e-4; time += period) {
    const nearest = onsets.reduce((best, onset) => (Math.abs(onset - time) < Math.abs(best - time) ? onset : best), time)
    beats.push(Number((Math.abs(nearest - time) < 0.06 ? nearest : time).toFixed(4)))
  }
  onProgress?.(1)
  if (mode === 'onset') return { tempo, beats: onsets, onsets }
  if (mode === 'bar') return { tempo, beats: beats.filter((_, index) => index % 4 === 0), onsets }
  return { tempo, beats, onsets }
}

export function makeClickTrack(sampleRate: number, bpm: number, seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(sampleRate * seconds))
  const period = Math.round((60 / bpm) * sampleRate)
  for (let start = 0; start < samples.length; start += period) {
    for (let i = 0; i < Math.min(64, samples.length - start); i += 1) {
      samples[start + i] = Math.sin((2 * Math.PI * 1000 * i) / sampleRate) * Math.exp(-i / 12)
    }
  }
  return samples
}
