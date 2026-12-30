const HEIC_BRANDS = ['heic', 'heif', 'mif1', 'msf1', 'heix', 'hevc', 'hevx']

export function looksLikeHeic(name: string, mimeType: string, bytes?: Uint8Array): boolean {
  const lower = name.toLowerCase()
  if (lower.endsWith('.heic') || lower.endsWith('.heif') || lower.endsWith('.hif')) return true
  if (mimeType.includes('heic') || mimeType.includes('heif')) return true
  if (!bytes || bytes.length < 12) return false
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase()
  const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
  return ftyp === 'ftyp' && HEIC_BRANDS.includes(brand)
}

export async function decodeHeicToPng(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const { decode } = await import('heifer-js')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const decoded = await decode(bytes)
  const canvas = document.createElement('canvas')
  canvas.width = decoded.width
  canvas.height = decoded.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not decode this HEIC photo.')
  const pixels = decoded.data instanceof Uint8ClampedArray ? decoded.data : new Uint8ClampedArray(decoded.data)
  ctx.putImageData(new ImageData(pixels, decoded.width, decoded.height), 0, 0)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((next) => (next ? resolve(next) : reject(new Error('Could not encode the HEIC photo.'))), 'image/png')
  })
  return { blob, width: decoded.width, height: decoded.height }
}
