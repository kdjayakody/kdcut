import { describe, expect, it } from 'vitest'
import { encodeGif } from './gifEncoder'

describe('gif encoder', () => {
  it('writes a GIF89a header and trailer', async () => {
    const rgba = new Uint8ClampedArray(2 * 2 * 4)
    rgba.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255])
    const blob = encodeGif({
      width: 2,
      height: 2,
      frames: [{ rgba, delayCs: 10 }],
    })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe('GIF89a')
    expect(bytes[bytes.length - 1]).toBe(0x3b)
  })
})
