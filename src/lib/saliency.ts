import { fftRadix2, nextPow2 } from './fft'

export interface SubjectCenter {
  x: number
  y: number
  score: number
}

function grayAt(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

/** Spectral-residual saliency plus a light skin-tone prior. Classical CV, no model weights. */
export function detectSubjectCenter(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): SubjectCenter {
  const size = nextPow2(Math.max(width, height, 8))
  const re = new Float64Array(size * size)
  const im = new Float64Array(size * size)
  for (let y = 0; y < size; y += 1) {
    const sy = Math.min(height - 1, Math.floor((y * height) / size))
    for (let x = 0; x < size; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x * width) / size))
      re[y * size + x] = grayAt(data, width, sx, sy)
    }
  }
  fft2(re, im, size, false)
  const logAmp = new Float64Array(size * size)
  for (let i = 0; i < re.length; i += 1) logAmp[i] = Math.log(Math.hypot(re[i], im[i]) + 1e-6)
  const smooth = boxBlur(logAmp, size, 3)
  for (let i = 0; i < re.length; i += 1) {
    const residual = Math.exp(logAmp[i] - smooth[i])
    const phase = Math.atan2(im[i], re[i])
    re[i] = residual * Math.cos(phase)
    im[i] = residual * Math.sin(phase)
  }
  fft2(re, im, size, true)
  let best = -Infinity
  let bx = width / 2
  let by = height / 2
  let mass = 0
  let mx = 0
  let my = 0
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(size - 1, Math.floor((y * size) / height))
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(size - 1, Math.floor((x * size) / width))
      const sal = re[sy * size + sx] ** 2 + im[sy * size + sx] ** 2
      const i = (y * width + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const skin = r > 80 && g > 40 && b > 20 && r > g && r > b && r - g > 12 ? 1.35 : 1
      const score = sal * skin
      mass += score
      mx += score * x
      my += score * y
      if (score > best) {
        best = score
        bx = x
        by = y
      }
    }
  }
  if (mass > 1e-6) {
    bx = mx / mass
    by = my / mass
  }
  return { x: bx / Math.max(1, width - 1), y: by / Math.max(1, height - 1), score: best }
}

function boxBlur(src: Float64Array, size: number, radius: number): Float64Array {
  const out = new Float64Array(src.length)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0
      let count = 0
      for (let j = -radius; j <= radius; j += 1) {
        const yy = Math.max(0, Math.min(size - 1, y + j))
        for (let i = -radius; i <= radius; i += 1) {
          const xx = Math.max(0, Math.min(size - 1, x + i))
          sum += src[yy * size + xx]
          count += 1
        }
      }
      out[y * size + x] = sum / count
    }
  }
  return out
}

function fft2(re: Float64Array, im: Float64Array, size: number, inverse: boolean): void {
  const rowRe = new Float64Array(size)
  const rowIm = new Float64Array(size)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      rowRe[x] = re[y * size + x]
      rowIm[x] = im[y * size + x]
    }
    fftRadix2(rowRe, rowIm, inverse)
    for (let x = 0; x < size; x += 1) {
      re[y * size + x] = rowRe[x]
      im[y * size + x] = rowIm[x]
    }
  }
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) {
      rowRe[y] = re[y * size + x]
      rowIm[y] = im[y * size + x]
    }
    fftRadix2(rowRe, rowIm, inverse)
    for (let y = 0; y < size; y += 1) {
      re[y * size + x] = rowRe[y]
      im[y * size + x] = rowIm[y]
    }
  }
}

export function smoothCenters(points: SubjectCenter[], speed: number): SubjectCenter[] {
  if (points.length === 0) return []
  const alpha = Math.max(0.05, Math.min(0.85, speed))
  const out: SubjectCenter[] = [{ ...points[0] }]
  for (let i = 1; i < points.length; i += 1) {
    const prev = out[i - 1]
    out.push({
      x: prev.x + (points[i].x - prev.x) * alpha,
      y: prev.y + (points[i].y - prev.y) * alpha,
      score: points[i].score,
    })
  }
  return out
}

export function reframeOffset(center: SubjectCenter, sourceAspect: number, targetAspect: number): { x: number; y: number } {
  if (targetAspect < sourceAspect) {
    return { x: 0.5 - (center.x - 0.5) * (sourceAspect / targetAspect - 1) * 0.5, y: 0.5 }
  }
  return { x: 0.5, y: 0.5 - (center.y - 0.5) * (targetAspect / sourceAspect - 1) * 0.5 }
}
