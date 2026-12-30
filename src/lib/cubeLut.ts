export interface ParsedLut {
  size: number
  data: number[]
  title: string
}

/** Parse a local .cube LUT. Values stay in 0..1. */
export function parseCubeLut(text: string): ParsedLut {
  const lines = text.split(/\r?\n/)
  let size = 0
  let title = 'LUT'
  const data: number[] = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+"?/, '').replace(/"$/, '') || title
      continue
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = Number(line.split(/\s+/)[1])
      continue
    }
    if (line.startsWith('DOMAIN_') || line.startsWith('LUT_1D')) continue
    const parts = line.split(/\s+/).map(Number)
    if (parts.length >= 3 && parts.every((value) => Number.isFinite(value))) {
      data.push(parts[0], parts[1], parts[2])
    }
  }
  if (!Number.isInteger(size) || size < 2 || size > 33) throw new Error('LUT size must be between 2 and 33')
  if (data.length !== size ** 3 * 3) throw new Error('LUT data does not match its size')
  return { size, data, title }
}

export function sampleLut(lut: number[], size: number, r: number, g: number, b: number): [number, number, number] {
  if (size < 2 || lut.length < size ** 3 * 3) return [r, g, b]
  const max = size - 1
  const x = Math.min(max, Math.max(0, r * max))
  const y = Math.min(max, Math.max(0, g * max))
  const z = Math.min(max, Math.max(0, b * max))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const z0 = Math.floor(z)
  const x1 = Math.min(max, x0 + 1)
  const y1 = Math.min(max, y0 + 1)
  const z1 = Math.min(max, z0 + 1)
  const tx = x - x0
  const ty = y - y0
  const tz = z - z0
  const at = (ix: number, iy: number, iz: number, channel: number) => lut[((iz * size + iy) * size + ix) * 3 + channel] ?? 0
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const out: [number, number, number] = [0, 0, 0]
  for (let channel = 0; channel < 3; channel += 1) {
    const c00 = lerp(at(x0, y0, z0, channel), at(x1, y0, z0, channel), tx)
    const c10 = lerp(at(x0, y1, z0, channel), at(x1, y1, z0, channel), tx)
    const c01 = lerp(at(x0, y0, z1, channel), at(x1, y0, z1, channel), tx)
    const c11 = lerp(at(x0, y1, z1, channel), at(x1, y1, z1, channel), tx)
    out[channel] = lerp(lerp(c00, c10, ty), lerp(c01, c11, ty), tz)
  }
  return out
}
