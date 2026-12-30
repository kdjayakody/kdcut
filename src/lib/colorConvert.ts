export type TransferKind = 'srgb' | 'bt709' | 'hlg' | 'pq' | 'unknown'

export interface ColorTags {
  primaries: string
  transfer: TransferKind
  matrix: string
  fullRange: boolean
}

export function transferFromVideoColorSpace(colorSpace: { transfer?: string | null } | null | undefined): TransferKind {
  const transfer = colorSpace?.transfer
  if (transfer === 'hlg' || transfer === 'arib-std-b67') return 'hlg'
  if (transfer === 'pq' || transfer === 'smpte2084') return 'pq'
  if (transfer === 'iec61966-2-1') return 'srgb'
  if (transfer === 'bt709') return 'bt709'
  return 'unknown'
}

function hlgToLinear(value: number): number {
  const a = 0.17883277
  const b = 0.28466892
  const c = 0.55991073
  if (value <= 0.5) return (value * value) / 3
  return (Math.exp((value - c) / a) + b) / 12
}

function pqToLinear(value: number): number {
  const m1 = 2610 / 16384
  const m2 = 2523 / 32
  const c1 = 3424 / 4096
  const c2 = 2413 / 128
  const c3 = 2392 / 128
  const vp = value ** (1 / m2)
  const num = Math.max(vp - c1, 0)
  const den = c2 - c3 * vp
  return (num / Math.max(den, 1e-6)) ** (1 / m1)
}

function linearToSrgb(value: number): number {
  const x = Math.min(1, Math.max(0, value))
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
}

function toneMapChannel(linear: number, peak: number): number {
  const mapped = linear / (1 + linear / Math.max(peak, 1e-4))
  return linearToSrgb(mapped * peak / (peak / (1 + 1)))
}

/** Convert HDR or wide-gamut pixels to SDR BT.709. BT.709/sRGB frames are left unchanged. */
export function toneMapRgba(data: Uint8ClampedArray, transfer: TransferKind): void {
  if (transfer === 'srgb' || transfer === 'bt709' || transfer === 'unknown') return
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const lr = transfer === 'hlg' ? hlgToLinear(r) : pqToLinear(r)
    const lg = transfer === 'hlg' ? hlgToLinear(g) : pqToLinear(g)
    const lb = transfer === 'hlg' ? hlgToLinear(b) : pqToLinear(b)
    const peak = transfer === 'hlg' ? 1 : 10
    data[i] = Math.round(toneMapChannel(lr, peak) * 255)
    data[i + 1] = Math.round(toneMapChannel(lg, peak) * 255)
    data[i + 2] = Math.round(toneMapChannel(lb, peak) * 255)
  }
}

export function applyToneMapToCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  transfer: TransferKind,
): void {
  if (transfer === 'srgb' || transfer === 'bt709' || transfer === 'unknown') return
  const image = ctx.getImageData(0, 0, width, height)
  toneMapRgba(image.data, transfer)
  ctx.putImageData(image, 0, 0)
}

export function exportColorTags(transfer: TransferKind): ColorTags {
  if (transfer === 'hlg' || transfer === 'pq') {
    return { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }
  }
  return { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }
}

export function canvasPrefersDisplayP3(): boolean {
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : null
    if (!canvas) return false
    const ctx = canvas.getContext('2d', { colorSpace: 'display-p3' })
    return Boolean(ctx)
  } catch {
    return false
  }
}
