/** Mix two PCM buffers. The SIMD WASM path uses the same formula when it is loaded. */
export function mixPcmScalar(left: Float32Array, right: Float32Array, gainL = 1, gainR = 1): Float32Array {
  const length = Math.min(left.length, right.length)
  const out = new Float32Array(length)
  for (let i = 0; i < length; i += 1) {
    out[i] = left[i] * gainL + right[i] * gainR
  }
  return out
}

export function yuvToRgbScalar(y: number, u: number, v: number): [number, number, number] {
  const r = y + 1.402 * (v - 128)
  const g = y - 0.344136 * (u - 128) - 0.714136 * (v - 128)
  const b = y + 1.772 * (u - 128)
  return [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
  ]
}

export function detectWasmSimd(): boolean {
  try {
    // A tiny SIMD module: i32.const 0, i8x16 splat via v128.const, drop, end.
    const bytes = Uint8Array.of(
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
      0x03, 0x02, 0x01, 0x00,
      0x0a, 0x0a, 0x01, 0x08, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0x1a, 0x0b,
    )
    return WebAssembly.validate(bytes)
  } catch {
    return false
  }
}
