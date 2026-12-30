/** In-place radix-2 FFT. Length must be a power of two. */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  if (n !== im.length || n === 0 || (n & (n - 1)) !== 0) {
    throw new Error('FFT length must be a power of two')
  }
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]
      re[i] = re[j]
      re[j] = tr
      const ti = im[i]
      im[i] = im[j]
      im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len
    const wlenRe = Math.cos(ang)
    const wlenIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let wr = 1
      let wi = 0
      for (let j = 0; j < len / 2; j += 1) {
        const ur = re[i + j]
        const ui = im[i + j]
        const vr = re[i + j + len / 2] * wr - im[i + j + len / 2] * wi
        const vi = re[i + j + len / 2] * wi + im[i + j + len / 2] * wr
        re[i + j] = ur + vr
        im[i + j] = ui + vi
        re[i + j + len / 2] = ur - vr
        im[i + j + len / 2] = ui - vi
        const nextWr = wr * wlenRe - wi * wlenIm
        wi = wr * wlenIm + wi * wlenRe
        wr = nextWr
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      re[i] /= n
      im[i] /= n
    }
  }
}

export function nextPow2(value: number): number {
  let n = 1
  while (n < value) n <<= 1
  return n
}

export function hann(size: number): Float64Array {
  const window = new Float64Array(size)
  if (size <= 1) {
    window[0] = 1
    return window
  }
  for (let i = 0; i < size; i += 1) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)))
  }
  return window
}
