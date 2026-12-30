import type { CornerPin } from './clipLook'

function solveHomography(src: Array<[number, number]>, dst: Array<[number, number]>): number[] | null {
  const a: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = src[i]
    const [u, v] = dst[i]
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  const n = 8
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row
    }
    if (Math.abs(a[pivot][col]) < 1e-10) return null
    ;[a[col], a[pivot]] = [a[pivot], a[col]]
    ;[b[col], b[pivot]] = [b[pivot], b[col]]
    const div = a[col][col]
    for (let j = col; j < n; j += 1) a[col][j] /= div
    b[col] /= div
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue
      const factor = a[row][col]
      for (let j = col; j < n; j += 1) a[row][j] -= factor * a[col][j]
      b[row] -= factor * b[col]
    }
  }
  return [...b, 1]
}

export function defaultCornerPin(): CornerPin {
  return { enabled: false, tl: [0, 0], tr: [1, 0], br: [1, 1], bl: [0, 1] }
}

/** Warp source pixels into destination using a perspective homography. */
export function warpCornerPin(source: ImageData, pin: CornerPin): ImageData {
  const width = source.width
  const height = source.height
  const dst: Array<[number, number]> = [
    [pin.tl[0] * width, pin.tl[1] * height],
    [pin.tr[0] * width, pin.tr[1] * height],
    [pin.br[0] * width, pin.br[1] * height],
    [pin.bl[0] * width, pin.bl[1] * height],
  ]
  const src: Array<[number, number]> = [[0, 0], [width, 0], [width, height], [0, height]]
  const inverse = solveHomography(dst, src)
  const out = new ImageData(width, height)
  if (!inverse) return source
  const sample = (x: number, y: number, channel: number) => {
    const ix = Math.min(width - 1, Math.max(0, Math.round(x)))
    const iy = Math.min(height - 1, Math.max(0, Math.round(y)))
    return source.data[(iy * width + ix) * 4 + channel]
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const w = inverse[6] * x + inverse[7] * y + inverse[8]
      if (Math.abs(w) < 1e-8) continue
      const sx = (inverse[0] * x + inverse[1] * y + inverse[2]) / w
      const sy = (inverse[3] * x + inverse[4] * y + inverse[5]) / w
      if (sx < -0.5 || sy < -0.5 || sx > width - 0.5 || sy > height - 0.5) continue
      const i = (y * width + x) * 4
      out.data[i] = sample(sx, sy, 0)
      out.data[i + 1] = sample(sx, sy, 1)
      out.data[i + 2] = sample(sx, sy, 2)
      out.data[i + 3] = sample(sx, sy, 3)
    }
  }
  return out
}
