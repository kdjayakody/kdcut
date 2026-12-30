export interface SceneCut {
  time: number
  score: number
}

export function histogramRgb(data: Uint8ClampedArray, bins = 16): Float32Array {
  const hist = new Float32Array(bins * 3)
  const pixels = data.length / 4
  if (pixels <= 0) return hist
  for (let i = 0; i < data.length; i += 4) {
    hist[Math.min(bins - 1, Math.floor((data[i] / 256) * bins))] += 1
    hist[bins + Math.min(bins - 1, Math.floor((data[i + 1] / 256) * bins))] += 1
    hist[bins * 2 + Math.min(bins - 1, Math.floor((data[i + 2] / 256) * bins))] += 1
  }
  for (let i = 0; i < hist.length; i += 1) hist[i] /= pixels
  return hist
}

export function histogramDistance(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < n; i += 1) sum += Math.abs(a[i] - b[i])
  return sum / 2
}

export function frameDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const n = Math.min(a.length, b.length)
  if (n === 0) return 0
  let sum = 0
  let count = 0
  for (let i = 0; i < n; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
    count += 1
  }
  return count === 0 ? 0 : sum / (count * 255 * 3)
}

export function detectSceneCuts(
  frames: Array<{ time: number; pixels: Uint8ClampedArray }>,
  sensitivity: number,
): SceneCut[] {
  const threshold = Math.max(0.08, Math.min(0.85, 1 - sensitivity))
  const cuts: SceneCut[] = []
  for (let i = 1; i < frames.length; i += 1) {
    const prev = frames[i - 1]
    const next = frames[i]
    const hist = histogramDistance(histogramRgb(prev.pixels), histogramRgb(next.pixels))
    const diff = frameDifference(prev.pixels, next.pixels)
    const score = hist * 0.65 + diff * 0.35
    if (score >= threshold) cuts.push({ time: next.time, score })
  }
  return cuts
}
