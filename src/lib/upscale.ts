export type EnhanceScale = 1 | 2 | 4

const LANCZOS_A = 3

function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) return 1
  const pix = Math.PI * x
  return Math.sin(pix) / pix
}

function lanczos(x: number): number {
  const ax = Math.abs(x)
  if (ax >= LANCZOS_A) return 0
  return sinc(x) * sinc(x / LANCZOS_A)
}

function sampleChannel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  channel: number,
): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  let sum = 0
  let weight = 0
  for (let j = y0 - LANCZOS_A + 1; j <= y0 + LANCZOS_A; j += 1) {
    const yy = Math.max(0, Math.min(height - 1, j))
    const wy = lanczos(y - j)
    for (let i = x0 - LANCZOS_A + 1; i <= x0 + LANCZOS_A; i += 1) {
      const xx = Math.max(0, Math.min(width - 1, i))
      const w = wy * lanczos(x - i)
      sum += data[(yy * width + xx) * 4 + channel] * w
      weight += w
    }
  }
  return weight === 0 ? 0 : sum / weight
}

export function upscaleRgba(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  scale: EnhanceScale,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (scale === 1) return { data: new Uint8ClampedArray(source), width, height }
  const outW = width * scale
  const outH = height * scale
  const out = new Uint8ClampedArray(outW * outH * 4)
  for (let y = 0; y < outH; y += 1) {
    const sy = (y + 0.5) / scale - 0.5
    for (let x = 0; x < outW; x += 1) {
      const sx = (x + 0.5) / scale - 0.5
      const i = (y * outW + x) * 4
      out[i] = sampleChannel(source, width, height, sx, sy, 0)
      out[i + 1] = sampleChannel(source, width, height, sx, sy, 1)
      out[i + 2] = sampleChannel(source, width, height, sx, sy, 2)
      out[i + 3] = sampleChannel(source, width, height, sx, sy, 3)
    }
  }
  unsharp(out, outW, outH, 0.35)
  return { data: out, width: outW, height: outH }
}

function unsharp(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const copy = new Uint8ClampedArray(data)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      for (let c = 0; c < 3; c += 1) {
        const i = (y * width + x) * 4 + c
        const blur =
          (copy[i - 4] + copy[i + 4] + copy[i - width * 4] + copy[i + width * 4] + copy[i] * 4) / 8
        data[i] = Math.max(0, Math.min(255, copy[i] + (copy[i] - blur) * amount))
      }
    }
  }
}

export function upscaleEstimate(width: number, height: number, scale: EnhanceScale, frames: number): {
  pixels: number
  bytes: number
  seconds: number
} {
  const pixels = width * scale * height * scale * Math.max(1, frames)
  return {
    pixels,
    bytes: pixels * 4,
    seconds: Math.max(0.2, pixels / 18_000_000),
  }
}
