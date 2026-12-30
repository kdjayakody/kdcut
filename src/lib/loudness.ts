/** Simplified ITU-R BS.1770 integrated loudness for offline measurement. */

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number; x1: number; x2: number; y1: number; y2: number }

function biquad(b0: number, b1: number, b2: number, a1: number, a2: number): Biquad {
  return { b0, b1, b2, a1, a2, x1: 0, x2: 0, y1: 0, y2: 0 }
}

function runBiquad(f: Biquad, x: number): number {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2
  f.x2 = f.x1
  f.x1 = x
  f.y2 = f.y1
  f.y1 = y
  return y
}

// ITU-R BS.1770 K-weighting: a high-shelf pre-filter followed by the RLB high-pass.
// Coefficients are the 48 kHz values from the standard, recomputed for other sample rates.
function kWeightingFilters(sampleRate: number): [Biquad, Biquad] {
  const shelfF0 = 1681.974450955533
  const shelfG = 3.999843853973347
  const shelfQ = 0.7071752369554196
  const k1 = Math.tan((Math.PI * shelfF0) / sampleRate)
  const vh = 10 ** (shelfG / 20)
  const vb = vh ** 0.4996667741545416
  const a0 = 1 + k1 / shelfQ + k1 * k1
  const shelf = biquad(
    (vh + (vb * k1) / shelfQ + k1 * k1) / a0,
    (2 * (k1 * k1 - vh)) / a0,
    (vh - (vb * k1) / shelfQ + k1 * k1) / a0,
    (2 * (k1 * k1 - 1)) / a0,
    (1 - k1 / shelfQ + k1 * k1) / a0,
  )
  const hpF0 = 38.13547087602444
  const hpQ = 0.5003270373238773
  const k2 = Math.tan((Math.PI * hpF0) / sampleRate)
  const d = 1 + k2 / hpQ + k2 * k2
  const high = biquad(1, -2, 1, (2 * (k2 * k2 - 1)) / d, (1 - k2 / hpQ + k2 * k2) / d)
  return [shelf, high]
}

export function measureLufs(channels: Float32Array[], sampleRate: number): number {
  if (channels.length === 0 || channels[0].length === 0 || sampleRate <= 0) return Number.NEGATIVE_INFINITY
  const length = channels[0].length
  const block = Math.max(1, Math.round(sampleRate * 0.4))
  const hop = Math.max(1, Math.round(sampleRate * 0.1))
  const weighted = channels.map((channel) => {
    const [shelf, high] = kWeightingFilters(sampleRate)
    const out = new Float32Array(channel.length)
    for (let i = 0; i < channel.length; i += 1) out[i] = runBiquad(high, runBiquad(shelf, channel[i] ?? 0))
    return out
  })

  const blocks: number[] = []
  for (let start = 0; start + block <= length; start += hop) {
    let sum = 0
    for (const channel of weighted) {
      let energy = 0
      for (let i = 0; i < block; i += 1) {
        const sample = channel[start + i] ?? 0
        energy += sample * sample
      }
      sum += energy / block
    }
    const loudness = -0.691 + 10 * Math.log10(Math.max(sum, 1e-12))
    blocks.push(loudness)
  }
  if (blocks.length === 0) {
    let energy = 0
    let count = 0
    for (const channel of weighted) {
      for (let i = 0; i < channel.length; i += 1) {
        energy += (channel[i] ?? 0) ** 2
        count += 1
      }
    }
    if (count === 0) return Number.NEGATIVE_INFINITY
    return -0.691 + 10 * Math.log10(Math.max(energy / count, 1e-12))
  }

  const absolute = blocks.filter((value) => value > -70)
  if (absolute.length === 0) return Number.NEGATIVE_INFINITY
  const ungated = absolute.reduce((sum, value) => sum + 10 ** (value / 10), 0) / absolute.length
  const relativeGate = -0.691 + 10 * Math.log10(ungated) - 10
  const gated = absolute.filter((value) => value > relativeGate)
  const used = gated.length > 0 ? gated : absolute
  const mean = used.reduce((sum, value) => sum + 10 ** (value / 10), 0) / used.length
  return -0.691 + 10 * Math.log10(Math.max(mean, 1e-12))
}

export function loudnessGain(measured: number, target: number): number {
  if (!Number.isFinite(measured) || !Number.isFinite(target)) return 1
  return 10 ** ((target - measured) / 20)
}

export function applyGain(channels: Float32Array[], gain: number): void {
  if (!Number.isFinite(gain) || Math.abs(gain - 1) < 1e-9) return
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) channel[i] *= gain
  }
}

export function measureChannelLufs(left: Float32Array, right: Float32Array, sampleRate: number): number {
  return measureLufs([left, right], sampleRate)
}
