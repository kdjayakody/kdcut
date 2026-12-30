import { cloneGrade, type ColorGrade } from './clipLook'

export interface AutoAdjustResult {
  exposure: number
  contrast: number
  temperature: number
  tint: number
}

/** Derive a grade from a sampled frame. Well-exposed frames stay near zero. */
export function analyzeAutoAdjust(image: ImageData): AutoAdjustResult {
  const { data } = image
  let count = 0
  let sumY = 0
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let minY = 1
  let maxY = 0
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sumY += y
    sumR += r
    sumG += g
    sumB += b
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
    count += 1
  }
  if (count === 0) return { exposure: 0, contrast: 0, temperature: 0, tint: 0 }
  const mean = sumY / count
  const exposure = Math.min(1.5, Math.max(-1.5, Math.log2(0.45 / Math.max(0.04, mean))))
  const span = Math.max(0.05, maxY - minY)
  const contrast = Math.min(0.35, Math.max(-0.2, (0.72 - span) * 0.6))
  const avgR = sumR / count
  const avgB = sumB / count
  const avgG = sumG / count
  const temperature = Math.min(0.4, Math.max(-0.4, (avgB - avgR) * 0.8))
  const tint = Math.min(0.3, Math.max(-0.3, (avgG - (avgR + avgB) / 2) * 0.6))
  const nearNeutral = Math.abs(mean - 0.45) < 0.04 && span > 0.55
  if (nearNeutral) return { exposure: 0, contrast: 0, temperature: 0, tint: 0 }
  return {
    exposure: Math.abs(exposure) < 0.04 ? 0 : exposure,
    contrast: Math.abs(contrast) < 0.03 ? 0 : contrast,
    temperature: Math.abs(temperature) < 0.03 ? 0 : temperature,
    tint: Math.abs(tint) < 0.03 ? 0 : tint,
  }
}

export function gradeFromAutoAdjust(current: ColorGrade | undefined, result: AutoAdjustResult): ColorGrade {
  const grade = cloneGrade(current)
  grade.exposure = result.exposure
  grade.contrast = result.contrast
  grade.temperature = result.temperature
  grade.tint = result.tint
  return grade
}
