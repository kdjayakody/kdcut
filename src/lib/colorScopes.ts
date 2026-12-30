export interface ScopeFrame {
  histogram: { r: Uint32Array; g: Uint32Array; b: Uint32Array; y: Uint32Array }
  waveform: Float32Array
  waveformWidth: number
  vectorscope: Uint32Array
  vectorscopeSize: number
}

export function emptyScopes(waveformWidth = 256, vectorscopeSize = 128): ScopeFrame {
  return {
    histogram: {
      r: new Uint32Array(256),
      g: new Uint32Array(256),
      b: new Uint32Array(256),
      y: new Uint32Array(256),
    },
    waveform: new Float32Array(waveformWidth * 256),
    waveformWidth,
    vectorscope: new Uint32Array(vectorscopeSize * vectorscopeSize),
    vectorscopeSize,
  }
}

export function computeScopes(image: ImageData, waveformWidth = 256, vectorscopeSize = 128): ScopeFrame {
  const scopes = emptyScopes(waveformWidth, vectorscopeSize)
  const { width, height, data } = image
  if (width <= 0 || height <= 0) return scopes
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const luma = Math.max(0, Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)))
      scopes.histogram.r[r] += 1
      scopes.histogram.g[g] += 1
      scopes.histogram.b[b] += 1
      scopes.histogram.y[luma] += 1
      const wx = Math.min(waveformWidth - 1, Math.floor((x / width) * waveformWidth))
      scopes.waveform[wx * 256 + luma] += 1
      const cb = Math.max(0, Math.min(vectorscopeSize - 1, Math.round(((b - luma) / 255) * (vectorscopeSize / 2) + vectorscopeSize / 2)))
      const cr = Math.max(0, Math.min(vectorscopeSize - 1, Math.round(((r - luma) / 255) * (vectorscopeSize / 2) + vectorscopeSize / 2)))
      scopes.vectorscope[cr * vectorscopeSize + cb] += 1
    }
  }
  return scopes
}

export function histogramPeak(values: Uint32Array): number {
  let peak = 0
  for (const value of values) if (value > peak) peak = value
  return peak
}
