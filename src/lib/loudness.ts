/** Simplified ITU-R BS.1770 integrated loudness for offline measurement. */

function kWeight(sample: number, state: { x1: number; x2: number; y1: number; y2: number }, sampleRate: number): number {
  // High-shelf + high-pass approximation of the K-weighting curve.
  const shelf = sampleRate >= 44100 ? 0.997 : 0.995
  const hp = 0.995
  const high = sample - state.x1 + shelf * state.y1
  state.x1 = sample
  state.y1 = high
  const out = high - state.x2 + hp * state.y2
  state.x2 = high
  state.y2 = out
  return out
}

export function measureLufs(channels: Float32Array[], sampleRate: number): number {
  if (channels.length === 0 || channels[0].length === 0 || sampleRate <= 0) return Number.NEGATIVE_INFINITY
  const length = channels[0].length
  const block = Math.max(1, Math.round(sampleRate * 0.4))
  const hop = Math.max(1, Math.round(sampleRate * 0.1))
  const states = channels.map(() => ({ x1: 0, x2: 0, y1: 0, y2: 0 }))
  const weighted = channels.map((channel, index) => {
    const out = new Float32Array(channel.length)
    for (let i = 0; i < channel.length; i += 1) out[i] = kWeight(channel[i] ?? 0, states[index], sampleRate)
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
