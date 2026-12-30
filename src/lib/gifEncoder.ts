/** Minimal GIF89a encoder with a 256-colour palette. Fully local. */

function writeString(bytes: number[], value: string): void {
  for (let i = 0; i < value.length; i += 1) bytes.push(value.charCodeAt(i))
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize
  const end = clear + 1
  let codeSize = minCodeSize + 1
  let nextCode = end + 1
  const dict = new Map<string, number>()
  const reset = () => {
    dict.clear()
    for (let i = 0; i < clear; i += 1) dict.set(String(i), i)
    codeSize = minCodeSize + 1
    nextCode = end + 1
  }
  reset()

  const out: number[] = []
  let bitBuffer = 0
  let bitCount = 0
  const writeCode = (code: number) => {
    bitBuffer |= code << bitCount
    bitCount += codeSize
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff)
      bitBuffer >>= 8
      bitCount -= 8
    }
  }

  writeCode(clear)
  let current = String(indices[0] ?? 0)
  for (let i = 1; i < indices.length; i += 1) {
    const next = current + ',' + String(indices[i])
    if (dict.has(next)) {
      current = next
      continue
    }
    writeCode(dict.get(current) ?? 0)
    if (nextCode < 4096) {
      dict.set(next, nextCode)
      nextCode += 1
      if (nextCode === (1 << codeSize) + 1 && codeSize < 12) codeSize += 1
    } else {
      writeCode(clear)
      reset()
    }
    current = String(indices[i])
  }
  writeCode(dict.get(current) ?? 0)
  writeCode(end)
  if (bitCount > 0) out.push(bitBuffer & 0xff)

  const packed: number[] = []
  for (let i = 0; i < out.length; i += 255) {
    const slice = out.slice(i, i + 255)
    packed.push(slice.length, ...slice)
  }
  packed.push(0)
  return Uint8Array.from(packed)
}

function quantize(rgba: Uint8ClampedArray): { palette: Uint8Array; indices: Uint8Array } {
  const palette = new Uint8Array(256 * 3)
  const indices = new Uint8Array(rgba.length / 4)
  const seen = new Map<number, number>()
  let next = 0
  for (let i = 0, p = 0; i < rgba.length; i += 4, p += 1) {
    const r = rgba[i] & 0xf8
    const g = rgba[i + 1] & 0xf8
    const b = rgba[i + 2] & 0xf8
    const key = (r << 16) | (g << 8) | b
    let index = seen.get(key)
    if (index === undefined) {
      if (next < 256) {
        index = next
        palette[next * 3] = r
        palette[next * 3 + 1] = g
        palette[next * 3 + 2] = b
        seen.set(key, next)
        next += 1
      } else {
        index = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6)
      }
    }
    indices[p] = index
  }
  return { palette, indices }
}

export function encodeGif(options: {
  width: number
  height: number
  frames: Array<{ rgba: Uint8ClampedArray; delayCs: number }>
  loop?: number
}): Blob {
  const bytes: number[] = []
  writeString(bytes, 'GIF89a')
  bytes.push(options.width & 0xff, options.width >> 8, options.height & 0xff, options.height >> 8)
  bytes.push(0xf7, 0, 0)
  const first = quantize(options.frames[0]?.rgba ?? new Uint8ClampedArray(options.width * options.height * 4))
  for (let i = 0; i < 256 * 3; i += 1) bytes.push(first.palette[i] ?? 0)

  bytes.push(0x21, 0xff, 0x0b)
  writeString(bytes, 'NETSCAPE2.0')
  bytes.push(3, 1, (options.loop ?? 0) & 0xff, ((options.loop ?? 0) >> 8) & 0xff, 0)

  for (const frame of options.frames) {
    const quantized = quantize(frame.rgba)
    bytes.push(0x21, 0xf9, 4, 0, frame.delayCs & 0xff, frame.delayCs >> 8, 0, 0)
    bytes.push(0x2c, 0, 0, 0, 0, options.width & 0xff, options.width >> 8, options.height & 0xff, options.height >> 8, 0x87)
    for (let i = 0; i < 256 * 3; i += 1) bytes.push(quantized.palette[i] ?? 0)
    bytes.push(8)
    const packed = lzwEncode(quantized.indices, 8)
    for (let i = 0; i < packed.length; i += 1) bytes.push(packed[i])
  }
  bytes.push(0x3b)
  return new Blob([Uint8Array.from(bytes)], { type: 'image/gif' })
}
