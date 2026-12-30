export type SlowMoMode = 'sample' | 'blend' | 'flow'

export function blendRgba(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  t: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(a.length)
  const mix = Math.max(0, Math.min(1, t))
  for (let i = 0; i < a.length; i += 1) out[i] = a[i] * (1 - mix) + b[i] * mix
  return out
}

function gray(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const xx = Math.max(0, Math.min(width - 1, x))
  const i = (y * width + xx) * 4
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

export function interpolateFlow(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
  t: number,
  block = 8,
  search = 6,
): Uint8ClampedArray {
  const mix = Math.max(0, Math.min(1, t))
  const out = new Uint8ClampedArray(a.length)
  for (let by = 0; by < height; by += block) {
    for (let bx = 0; bx < width; bx += block) {
      let best = Infinity
      let dx = 0
      let dy = 0
      for (let oy = -search; oy <= search; oy += 1) {
        for (let ox = -search; ox <= search; ox += 1) {
          let sad = 0
          for (let y = 0; y < block; y += 2) {
            const yy = Math.min(height - 1, by + y)
            for (let x = 0; x < block; x += 2) {
              const xx = Math.min(width - 1, bx + x)
              sad += Math.abs(gray(a, width, xx, yy) - gray(b, width, xx + ox, yy + oy))
            }
          }
          if (sad < best) {
            best = sad
            dx = ox
            dy = oy
          }
        }
      }
      for (let y = 0; y < block; y += 1) {
        const yy = by + y
        if (yy >= height) break
        for (let x = 0; x < block; x += 1) {
          const xx = bx + x
          if (xx >= width) break
          const ax = Math.max(0, Math.min(width - 1, Math.round(xx + dx * mix)))
          const ay = Math.max(0, Math.min(height - 1, Math.round(yy + dy * mix)))
          const bx2 = Math.max(0, Math.min(width - 1, Math.round(xx - dx * (1 - mix))))
          const by2 = Math.max(0, Math.min(height - 1, Math.round(yy - dy * (1 - mix))))
          const ia = (ay * width + ax) * 4
          const ib = (by2 * width + bx2) * 4
          const io = (yy * width + xx) * 4
          for (let c = 0; c < 4; c += 1) out[io + c] = a[ia + c] * (1 - mix) + b[ib + c] * mix
        }
      }
    }
  }
  return out
}

export function slowMoFraction(sourceTime: number, frameDuration: number): { t0: number; t1: number; frac: number } {
  const step = Math.max(1e-4, frameDuration)
  const t0 = Math.floor(sourceTime / step) * step
  const t1 = t0 + step
  return { t0, t1, frac: (sourceTime - t0) / step }
}
