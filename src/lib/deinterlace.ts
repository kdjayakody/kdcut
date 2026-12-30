export type DeinterlaceMode = 'off' | 'bob' | 'blend'

export function clipDeinterlace(clip: { deinterlace?: DeinterlaceMode | null }): DeinterlaceMode {
  return clip.deinterlace === 'bob' || clip.deinterlace === 'blend' ? clip.deinterlace : 'off'
}

/** Blend neighbouring fields so combing on motion is averaged away. */
export function deinterlaceBlend(data: Uint8ClampedArray, width: number, height: number): void {
  const row = width * 4
  const copy = new Uint8ClampedArray(data)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 0; x < row; x += 1) {
      const i = y * row + x
      data[i] = Math.round((copy[i - row] + copy[i] * 2 + copy[i + row]) / 4)
    }
  }
}

/** Bob: keep one field and interpolate the missing lines. */
export function deinterlaceBob(data: Uint8ClampedArray, width: number, height: number, field: 0 | 1 = 0): void {
  const row = width * 4
  const copy = new Uint8ClampedArray(data)
  for (let y = 0; y < height; y += 1) {
    if (y % 2 === field) continue
    const above = Math.max(0, y - 1)
    const below = Math.min(height - 1, y + 1)
    for (let x = 0; x < row; x += 1) {
      data[y * row + x] = Math.round((copy[above * row + x] + copy[below * row + x]) / 2)
    }
  }
}

export function applyDeinterlaceToCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  mode: DeinterlaceMode,
): void {
  if (mode === 'off' || width < 2 || height < 3) return
  const image = ctx.getImageData(0, 0, width, height)
  if (mode === 'blend') deinterlaceBlend(image.data, width, height)
  else deinterlaceBob(image.data, width, height)
  ctx.putImageData(image, 0, 0)
}

/** Comb metric: large line-to-line luma jumps that progressive frames usually lack. */
export function combingScore(data: Uint8ClampedArray, width: number, height: number): number {
  const row = width * 4
  let score = 0
  let count = 0
  for (let y = 1; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      const prev = ((y - 1) * width + x) * 4
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      const prevLuma = 0.2126 * data[prev] + 0.7152 * data[prev + 1] + 0.0722 * data[prev + 2]
      score += Math.abs(luma - prevLuma)
      count += 1
    }
  }
  void row
  return count === 0 ? 0 : score / count
}
