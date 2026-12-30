import { gradeIsIdentity, type ColorGrade, type ColorWheel, type CurvePoint } from './clipLook'
import { sampleLut } from './cubeLut'

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function curveAt(curve: CurvePoint[], x: number): number {
  if (curve.length === 0) return x
  if (x <= curve[0].x) return curve[0].y
  for (let i = 1; i < curve.length; i += 1) {
    const right = curve[i]
    const left = curve[i - 1]
    if (x <= right.x) {
      const span = Math.max(1e-6, right.x - left.x)
      const t = (x - left.x) / span
      return left.y + (right.y - left.y) * t
    }
  }
  return curve[curve.length - 1].y
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h / 6, s, l]
}

function hue2rgb(p: number, q: number, t: number): number {
  let value = t
  if (value < 0) value += 1
  if (value > 1) value -= 1
  if (value < 1 / 6) return p + (q - p) * 6 * value
  if (value < 1 / 2) return q
  if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)]
}

function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function gradePixel(r: number, g: number, b: number, grade: ColorGrade): [number, number, number] {
  let rr = r
  let gg = g
  let bb = b
  const exposure = 2 ** grade.exposure
  rr *= exposure
  gg *= exposure
  bb *= exposure

  rr += grade.temperature * 0.12
  bb -= grade.temperature * 0.12
  gg += grade.tint * 0.1
  rr -= grade.tint * 0.04
  bb -= grade.tint * 0.04

  const contrast = 1 + grade.contrast
  rr = (rr - 0.5) * contrast + 0.5
  gg = (gg - 0.5) * contrast + 0.5
  bb = (bb - 0.5) * contrast + 0.5

  const y = luma(clamp01(rr), clamp01(gg), clamp01(bb))
  const shadowW = (1 - y) ** 2
  const highW = y ** 2
  rr += grade.shadows * 0.35 * shadowW + grade.highlights * 0.35 * highW
  gg += grade.shadows * 0.35 * shadowW + grade.highlights * 0.35 * highW
  bb += grade.shadows * 0.35 * shadowW + grade.highlights * 0.35 * highW

  // Lift moves shadows, gamma moves midtones, gain moves highlights.
  const liftAmt = (channel: number, wheel: ColorWheel) => channel + (wheel.master + 0) * (1 - channel)
  rr = liftAmt(rr, grade.lift) + grade.lift.r * (1 - clamp01(rr))
  gg = liftAmt(gg, grade.lift) + grade.lift.g * (1 - clamp01(gg))
  bb = liftAmt(bb, grade.lift) + grade.lift.b * (1 - clamp01(bb))

  const mid = (channel: number, wheel: ColorWheel, extra: number) => {
    const safe = Math.max(1e-4, channel)
    const power = 1 / Math.max(0.05, 1 + wheel.master + extra)
    return safe ** power
  }
  rr = mid(clamp01(rr), grade.gamma, grade.gamma.r)
  gg = mid(clamp01(gg), grade.gamma, grade.gamma.g)
  bb = mid(clamp01(bb), grade.gamma, grade.gamma.b)

  rr = rr * (1 + grade.gain.master + grade.gain.r) + grade.offset.master + grade.offset.r
  gg = gg * (1 + grade.gain.master + grade.gain.g) + grade.offset.master + grade.offset.g
  bb = bb * (1 + grade.gain.master + grade.gain.b) + grade.offset.master + grade.offset.b

  rr = curveAt(grade.curve, clamp01(rr))
  gg = curveAt(grade.curve, clamp01(gg))
  bb = curveAt(grade.curve, clamp01(bb))

  if (grade.hue !== 0 || grade.saturation !== 0 || grade.lightness !== 0) {
    const [h, s, l] = rgbToHsl(clamp01(rr), clamp01(gg), clamp01(bb))
    const next = hslToRgb((h + grade.hue / 360 + 1) % 1, clamp01(s * (1 + grade.saturation)), clamp01(l + grade.lightness * 0.5))
    rr = next[0]
    gg = next[1]
    bb = next[2]
  }

  if (grade.lutSize >= 2 && grade.lutIntensity > 0) {
    const sampled = sampleLut(grade.lut, grade.lutSize, clamp01(rr), clamp01(gg), clamp01(bb))
    rr = rr + (sampled[0] - rr) * grade.lutIntensity
    gg = gg + (sampled[1] - gg) * grade.lutIntensity
    bb = bb + (sampled[2] - bb) * grade.lutIntensity
  }

  return [clamp01(rr), clamp01(gg), clamp01(bb)]
}

export function applyGrade(image: ImageData, grade: ColorGrade | undefined): void {
  if (!grade || gradeIsIdentity(grade)) return
  const { data } = image
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    const [r, g, b] = gradePixel(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, grade)
    data[i] = Math.round(r * 255)
    data[i + 1] = Math.round(g * 255)
    data[i + 2] = Math.round(b * 255)
  }
}
