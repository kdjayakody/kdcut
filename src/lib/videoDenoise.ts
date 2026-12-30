export interface DenoiseSettings {
  luma: number
  chroma: number
}

export function clampDenoise(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value ?? 0))
}

export function clipDenoise(clip: { denoiseLuma?: number; denoiseChroma?: number }): DenoiseSettings {
  return { luma: clampDenoise(clip.denoiseLuma), chroma: clampDenoise(clip.denoiseChroma) }
}

export function denoiseActive(settings: DenoiseSettings): boolean {
  return settings.luma > 0.001 || settings.chroma > 0.001
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Edge-aware spatial denoise. Neighbours that differ a lot in luma keep their original colour. */
export function denoiseImageData(image: ImageData, settings: DenoiseSettings): ImageData {
  const lumaStrength = clampDenoise(settings.luma)
  const chromaStrength = clampDenoise(settings.chroma)
  if (!denoiseActive({ luma: lumaStrength, chroma: chromaStrength })) return image
  const { width, height, data } = image
  const src = new Uint8ClampedArray(data)
  const radius = lumaStrength > 0.66 || chromaStrength > 0.66 ? 2 : 1
  const lumaSigma = 8 + lumaStrength * 28
  const chromaSigma = 10 + chromaStrength * 36

  // Precompute luma and the Gaussian weights so the inner loop avoids per-pixel exp() and hypot().
  const lumaPlane = new Float32Array(width * height)
  for (let p = 0, i = 0; p < lumaPlane.length; p += 1, i += 4) lumaPlane[p] = lumaOf(src[i], src[i + 1], src[i + 2])
  const span = radius * 2 + 1
  const spatialWeights = new Float32Array(span * span)
  for (let oy = -radius; oy <= radius; oy += 1) {
    for (let ox = -radius; ox <= radius; ox += 1) {
      spatialWeights[(oy + radius) * span + ox + radius] = Math.exp(-(ox * ox + oy * oy) / 2)
    }
  }
  const lumaWeights = new Float32Array(256)
  for (let d = 0; d < 256; d += 1) lumaWeights[d] = Math.exp(-(d * d) / (2 * lumaSigma * lumaSigma))
  const chromaWeights = new Float32Array(3 * 255 * 255 + 1)
  for (let d = 0; d < chromaWeights.length; d += 1) chromaWeights[d] = Math.exp(-d / (2 * chromaSigma * chromaSigma))

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x
      const i = p * 4
      const cr = src[i]
      const cg = src[i + 1]
      const cb = src[i + 2]
      const cy = lumaPlane[p]
      let wSum = 0
      let rSum = 0
      let gSum = 0
      let bSum = 0
      let ySum = 0
      for (let oy = -radius; oy <= radius; oy += 1) {
        const yy = y + oy
        if (yy < 0 || yy >= height) continue
        for (let ox = -radius; ox <= radius; ox += 1) {
          const xx = x + ox
          if (xx < 0 || xx >= width) continue
          const q = yy * width + xx
          const j = q * 4
          const nr = src[j]
          const ng = src[j + 1]
          const nb = src[j + 2]
          const ny = lumaPlane[q]
          const dy = Math.min(255, Math.round(Math.abs(ny - cy)))
          const dr = nr - cr
          const dg = ng - cg
          const db = nb - cb
          const spatial = spatialWeights[(oy + radius) * span + ox + radius]
          const lumaW = spatial * lumaWeights[dy]
          const chromaW = spatial * chromaWeights[dr * dr + dg * dg + db * db]
          const w = lumaStrength * lumaW + chromaStrength * chromaW + 1e-6
          wSum += w
          rSum += nr * w
          gSum += ng * w
          bSum += nb * w
          ySum += ny * w
        }
      }
      const avgR = rSum / wSum
      const avgG = gSum / wSum
      const avgB = bSum / wSum
      const avgY = ySum / wSum
      const mixY = cy + (avgY - cy) * lumaStrength
      const scale = cy > 1e-3 ? mixY / cy : 1
      const nextR = cr * scale
      const nextG = cg * scale
      const nextB = cb * scale
      data[i] = nextR + (avgR - nextR) * chromaStrength
      data[i + 1] = nextG + (avgG - nextG) * chromaStrength
      data[i + 2] = nextB + (avgB - nextB) * chromaStrength
    }
  }
  return image
}

export function applyDenoiseToCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  settings: DenoiseSettings,
): void {
  if (!denoiseActive(settings) || width <= 0 || height <= 0) return
  const image = ctx.getImageData(0, 0, width, height)
  denoiseImageData(image, settings)
  ctx.putImageData(image, 0, 0)
}

export function noiseVariance(image: ImageData): number {
  const { data } = image
  let sum = 0
  let sumSq = 0
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    const y = lumaOf(data[i], data[i + 1], data[i + 2])
    sum += y
    sumSq += y * y
    count += 1
  }
  if (count === 0) return 0
  const mean = sum / count
  return sumSq / count - mean * mean
}
