export interface SyncResult {
  /** Seconds to add to the candidate so it lines up with the reference. */
  offset: number
  score: number
}

function downsample(samples: Float32Array, factor: number): Float32Array {
  const length = Math.max(1, Math.floor(samples.length / factor))
  const out = new Float32Array(length)
  for (let i = 0; i < length; i += 1) {
    let sum = 0
    const start = i * factor
    const end = Math.min(samples.length, start + factor)
    for (let j = start; j < end; j += 1) sum += Math.abs(samples[j])
    out[i] = sum / Math.max(1, end - start)
  }
  return out
}

export function syncByAudio(
  reference: Float32Array,
  candidate: Float32Array,
  sampleRate: number,
  maxOffsetSec = 8,
): SyncResult {
  const factor = Math.max(1, Math.round(sampleRate / 4000))
  const a = downsample(reference, factor)
  const b = downsample(candidate, factor)
  const rate = sampleRate / factor
  const maxLag = Math.min(Math.round(maxOffsetSec * rate), Math.max(a.length, b.length) - 1)
  let bestLag = 0
  let best = -Infinity
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    let sum = 0
    let count = 0
    let normA = 0
    let normB = 0
    for (let i = 0; i < a.length; i += 1) {
      const j = i - lag
      if (j < 0 || j >= b.length) continue
      sum += a[i] * b[j]
      normA += a[i] * a[i]
      normB += b[j] * b[j]
      count += 1
    }
    const denom = Math.sqrt(normA * normB)
    const score = count > 8 && denom > 1e-9 ? sum / denom : -Infinity
    if (score > best + 1e-6 || (Math.abs(score - best) <= 1e-6 && Math.abs(lag) < Math.abs(bestLag))) {
      best = score
      bestLag = lag
    }
  }
  return { offset: bestLag / rate, score: best }
}
