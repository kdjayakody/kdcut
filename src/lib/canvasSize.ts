export const MIN_CANVAS_SIZE = 16
export const MAX_CANVAS_SIZE = 4096

export function validateCanvasSize(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return 'Width and height must be whole numbers of pixels.'
  }
  if (width < MIN_CANVAS_SIZE || height < MIN_CANVAS_SIZE) {
    return `Width and height must be at least ${MIN_CANVAS_SIZE} pixels.`
  }
  if (width > MAX_CANVAS_SIZE || height > MAX_CANVAS_SIZE) {
    return `Width and height must be at most ${MAX_CANVAS_SIZE} pixels.`
  }
  if (width % 2 !== 0 || height % 2 !== 0) {
    return 'Width and height must be even so video encoders can use them.'
  }
  return null
}
