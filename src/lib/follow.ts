export function followPosition(x: number, left: number, width: number, header: number) {
  if (width <= header) return left
  if (x < left + header || x + 2 > left + width) {
    return Math.max(0, x - header - (width - header) / 4)
  }
  return left
}
