export interface EqSettings {
  low: number
  mid: number
  high: number
}

export interface CompressorSettings {
  enabled: boolean
  threshold: number
  ratio: number
  attack: number
  release: number
  makeup: number
}

export const DEFAULT_EQ: EqSettings = { low: 0, mid: 0, high: 0 }

export const DEFAULT_COMPRESSOR: CompressorSettings = {
  enabled: false,
  threshold: -18,
  ratio: 3,
  attack: 0.01,
  release: 0.15,
  makeup: 0,
}

export const EFFECT_PRESETS = {
  voice: {
    label: 'Voice clarity',
    eq: { low: -2, mid: 3, high: 2 },
    compressor: { enabled: true, threshold: -20, ratio: 3, attack: 0.008, release: 0.12, makeup: 2 },
  },
  podcast: {
    label: 'Podcast',
    eq: { low: -1, mid: 2, high: 1 },
    compressor: { enabled: true, threshold: -16, ratio: 4, attack: 0.005, release: 0.18, makeup: 3 },
  },
} as const

export function clampEq(eq: Partial<EqSettings> | undefined): EqSettings {
  const clamp = (value: number | undefined) => {
    if (!Number.isFinite(value)) return 0
    return Math.min(12, Math.max(-12, value ?? 0))
  }
  return { low: clamp(eq?.low), mid: clamp(eq?.mid), high: clamp(eq?.high) }
}

export function connectEq(ctx: BaseAudioContext, input: AudioNode, eq: EqSettings): AudioNode {
  const low = ctx.createBiquadFilter()
  low.type = 'lowshelf'
  low.frequency.value = 180
  low.gain.value = eq.low
  const mid = ctx.createBiquadFilter()
  mid.type = 'peaking'
  mid.frequency.value = 1200
  mid.Q.value = 0.9
  mid.gain.value = eq.mid
  const high = ctx.createBiquadFilter()
  high.type = 'highshelf'
  high.frequency.value = 4500
  high.gain.value = eq.high
  input.connect(low)
  low.connect(mid)
  mid.connect(high)
  return high
}

export function connectCompressor(
  ctx: BaseAudioContext,
  input: AudioNode,
  settings: CompressorSettings,
): AudioNode {
  if (!settings.enabled) return input
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = settings.threshold
  compressor.ratio.value = settings.ratio
  compressor.attack.value = settings.attack
  compressor.release.value = settings.release
  const makeup = ctx.createGain()
  makeup.gain.value = 10 ** (settings.makeup / 20)
  input.connect(compressor)
  compressor.connect(makeup)
  return makeup
}

export function effectKey(eq?: EqSettings, compressor?: CompressorSettings): string {
  return JSON.stringify({ eq: clampEq(eq), compressor: compressor ?? DEFAULT_COMPRESSOR })
}
