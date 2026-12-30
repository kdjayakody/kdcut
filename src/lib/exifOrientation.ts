/** JPEG EXIF orientation values 1–8. Other files report 1. */
export function readExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break
    const marker = bytes[offset + 1]
    const size = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (size < 2 || offset + 2 + size > bytes.length) break
    if (marker === 0xe1) {
      const start = offset + 4
      if (start + 6 <= bytes.length && bytes[start] === 0x45 && bytes[start + 1] === 0x78 && bytes[start + 2] === 0x69 && bytes[start + 3] === 0x66) {
        return parseTiffOrientation(bytes, start + 6, offset + 2 + size)
      }
    }
    if (marker === 0xda) break
    offset += 2 + size
  }
  return 1
}

function parseTiffOrientation(bytes: Uint8Array, start: number, end: number): number {
  if (start + 8 > end) return 1
  const little = bytes[start] === 0x49 && bytes[start + 1] === 0x49
  const big = bytes[start] === 0x4d && bytes[start + 1] === 0x4d
  if (!little && !big) return 1
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, little)
  const u32 = (at: number) => view.getUint32(at, little)
  const ifd = start + u32(start + 4)
  if (ifd + 2 > end) return 1
  const count = u16(ifd)
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > end) break
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8)
      return value >= 1 && value <= 8 ? value : 1
    }
  }
  return 1
}

export function orientedSize(width: number, height: number, orientation: number): { width: number; height: number } {
  if (orientation >= 5 && orientation <= 8) return { width: height, height: width }
  return { width, height }
}

export async function rasterizeOrientedImage(blob: Blob, orientation: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob)
  const size = orientedSize(bitmap.width, bitmap.height, orientation)
  if (orientation === 1) {
    const width = bitmap.width
    const height = bitmap.height
    bitmap.close()
    return { blob, width, height }
  }
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('Could not apply photo orientation.')
  }
  ctx.save()
  switch (orientation) {
    case 2:
      ctx.translate(size.width, 0)
      ctx.scale(-1, 1)
      break
    case 3:
      ctx.translate(size.width, size.height)
      ctx.rotate(Math.PI)
      break
    case 4:
      ctx.translate(0, size.height)
      ctx.scale(1, -1)
      break
    case 5:
      ctx.rotate(0.5 * Math.PI)
      ctx.scale(1, -1)
      break
    case 6:
      ctx.translate(size.width, 0)
      ctx.rotate(0.5 * Math.PI)
      break
    case 7:
      ctx.translate(size.width, size.height)
      ctx.rotate(0.5 * Math.PI)
      ctx.scale(-1, 1)
      break
    case 8:
      ctx.translate(0, size.height)
      ctx.rotate(-0.5 * Math.PI)
      break
    default:
      break
  }
  ctx.drawImage(bitmap, 0, 0)
  ctx.restore()
  bitmap.close()
  const oriented = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((next) => (next ? resolve(next) : reject(new Error('Could not encode the oriented photo.'))), 'image/jpeg', 0.92)
  })
  return { blob: oriented, width: size.width, height: size.height }
}
