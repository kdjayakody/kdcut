export interface MeterReading {
  peakL: number
  peakR: number
  rms: number
  lufs: number
  clipped: boolean
}

export function emptyMeter(): MeterReading {
  return { peakL: 0, peakR: 0, rms: 0, lufs: Number.NEGATIVE_INFINITY, clipped: false }
}

export function peakFromTimeDomain(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.abs(samples[i] ?? 0)
    if (value > peak) peak = value
  }
  return peak
}

export function rmsFromTimeDomain(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i] ?? 0
    sum += value * value
  }
  return Math.sqrt(sum / samples.length)
}

/** Approximate short-term loudness from RMS. 0 dBFS sine is about -3 LUFS. */
export function lufsFromRms(rms: number): number {
  if (rms <= 1e-8) return Number.NEGATIVE_INFINITY
  return 20 * Math.log10(rms) - 0.691
}

export function meterFromChannels(left: Float32Array, right: Float32Array): MeterReading {
  const peakL = peakFromTimeDomain(left)
  const peakR = peakFromTimeDomain(right)
  const rms = (rmsFromTimeDomain(left) + rmsFromTimeDomain(right)) / 2
  return {
    peakL,
    peakR,
    rms,
    lufs: lufsFromRms(rms),
    clipped: peakL >= 0.999 || peakR >= 0.999,
  }
}

export function formatLufs(lufs: number): string {
  if (!Number.isFinite(lufs)) return '−∞ LUFS'
  return `${lufs.toFixed(1)} LUFS`
}
