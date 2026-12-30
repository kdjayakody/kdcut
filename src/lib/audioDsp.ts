export const VOICE_PRESETS = ['chipmunk', 'deep', 'robot', 'hall', 'phone'] as const
export type VoicePreset = (typeof VOICE_PRESETS)[number]

export interface VoiceEffectSettings {
  enabled: boolean
  preset?: VoicePreset
  pitch: number
  robot: number
  echo: number
  reverb: number
}

export const DEFAULT_VOICE: VoiceEffectSettings = {
  enabled: false,
  pitch: 0,
  robot: 0,
  echo: 0,
  reverb: 0,
}

export const VOICE_PRESET_SETTINGS: Record<VoicePreset, VoiceEffectSettings> = {
  chipmunk: { enabled: true, preset: 'chipmunk', pitch: 7, robot: 0, echo: 0, reverb: 0.05 },
  deep: { enabled: true, preset: 'deep', pitch: -5, robot: 0, echo: 0.05, reverb: 0.1 },
  robot: { enabled: true, preset: 'robot', pitch: 0, robot: 0.85, echo: 0.1, reverb: 0.05 },
  hall: { enabled: true, preset: 'hall', pitch: 0, robot: 0, echo: 0.15, reverb: 0.7 },
  phone: { enabled: true, preset: 'phone', pitch: 0, robot: 0.15, echo: 0, reverb: 0 },
}

export function clampVoice(settings: Partial<VoiceEffectSettings> | undefined): VoiceEffectSettings {
  const pitch = Number.isFinite(settings?.pitch) ? Math.min(12, Math.max(-12, settings!.pitch!)) : 0
  const robot = Number.isFinite(settings?.robot) ? Math.min(1, Math.max(0, settings!.robot!)) : 0
  const echo = Number.isFinite(settings?.echo) ? Math.min(1, Math.max(0, settings!.echo!)) : 0
  const reverb = Number.isFinite(settings?.reverb) ? Math.min(1, Math.max(0, settings!.reverb!)) : 0
  return {
    enabled: Boolean(settings?.enabled),
    preset: settings?.preset && (VOICE_PRESETS as readonly string[]).includes(settings.preset) ? settings.preset : undefined,
    pitch,
    robot,
    echo,
    reverb,
  }
}

export function voiceActive(settings: VoiceEffectSettings | undefined): boolean {
  const voice = clampVoice(settings)
  return voice.enabled && (Math.abs(voice.pitch) > 0.01 || voice.robot > 0.01 || voice.echo > 0.01 || voice.reverb > 0.01)
}

function pitchShiftChannel(input: Float32Array, semitones: number): Float32Array {
  if (Math.abs(semitones) < 0.01) return input
  const ratio = 2 ** (semitones / 12)
  const output = new Float32Array(input.length)
  const window = 1024
  const hop = 256
  const hann = new Float32Array(window)
  for (let i = 0; i < window; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (window - 1))
  const grain = new Float32Array(window)
  for (let pos = 0; pos < input.length; pos += hop) {
    for (let i = 0; i < window; i += 1) {
      const src = pos + i * ratio
      const i0 = Math.floor(src)
      const frac = src - i0
      const a = input[i0] ?? 0
      const b = input[i0 + 1] ?? 0
      grain[i] = (a + (b - a) * frac) * hann[i]
    }
    for (let i = 0; i < window; i += 1) {
      const dest = pos + i
      if (dest < output.length) output[dest] += grain[i]
    }
  }
  let peak = 0
  for (let i = 0; i < output.length; i += 1) peak = Math.max(peak, Math.abs(output[i]))
  if (peak > 1) {
    for (let i = 0; i < output.length; i += 1) output[i] /= peak
  }
  return output
}

function applyRobot(channel: Float32Array, amount: number, sampleRate: number): void {
  if (amount <= 0.01) return
  const freq = 30 + amount * 90
  for (let i = 0; i < channel.length; i += 1) {
    const carrier = Math.sin((2 * Math.PI * freq * i) / sampleRate)
    channel[i] = channel[i] * (1 - amount) + channel[i] * carrier * amount
  }
}

function applyEcho(channel: Float32Array, amount: number, sampleRate: number): void {
  if (amount <= 0.01) return
  const delay = Math.max(1, Math.round(sampleRate * (0.12 + amount * 0.18)))
  const feedback = 0.25 + amount * 0.45
  const wet = 0.2 + amount * 0.5
  for (let i = delay; i < channel.length; i += 1) {
    channel[i] += channel[i - delay] * feedback * wet
  }
}

function applyReverb(channel: Float32Array, amount: number, sampleRate: number): void {
  if (amount <= 0.01) return
  const delays = [0.029, 0.037, 0.041, 0.043].map((seconds) => Math.max(1, Math.round(seconds * sampleRate * (1 + amount))))
  const decay = 0.55 + amount * 0.3
  for (const delay of delays) {
    for (let i = delay; i < channel.length; i += 1) {
      channel[i] += channel[i - delay] * decay * amount * 0.25
    }
  }
}

function applyPhone(channel: Float32Array, sampleRate: number): void {
  let low = 0
  let high = 0
  const hp = Math.exp((-2 * Math.PI * 300) / sampleRate)
  const lp = Math.exp((-2 * Math.PI * 3400) / sampleRate)
  for (let i = 0; i < channel.length; i += 1) {
    high = hp * (high + channel[i] - (i > 0 ? channel[i - 1] : 0))
    low = (1 - lp) * high + lp * low
    channel[i] = low
  }
}

export function processVoiceChannel(input: Float32Array, settings: VoiceEffectSettings, sampleRate: number): Float32Array {
  const voice = clampVoice(settings)
  if (!voice.enabled) return input
  let channel = Math.abs(voice.pitch) > 0.01 ? pitchShiftChannel(input, voice.pitch) : new Float32Array(input)
  if (voice.preset === 'phone') applyPhone(channel, sampleRate)
  applyRobot(channel, voice.robot, sampleRate)
  applyEcho(channel, voice.echo, sampleRate)
  applyReverb(channel, voice.reverb, sampleRate)
  return channel
}

export function processVoiceChannels(
  left: Float32Array,
  right: Float32Array,
  settings: VoiceEffectSettings | undefined,
  sampleRate: number,
): { left: Float32Array; right: Float32Array } {
  const voice = clampVoice(settings)
  if (!voiceActive(voice)) return { left, right }
  return {
    left: processVoiceChannel(left, voice, sampleRate),
    right: processVoiceChannel(right, voice, sampleRate),
  }
}

/** Spectral-style gate: quiet frames are pulled toward silence. */
export function reduceNoiseChannel(input: Float32Array, amount: number, sampleRate: number): Float32Array {
  const strength = Math.min(1, Math.max(0, amount))
  if (strength <= 0.01) return input
  const output = new Float32Array(input.length)
  const frame = Math.max(64, Math.round(sampleRate * 0.02))
  const threshold = 0.01 + (1 - strength) * 0.04
  for (let start = 0; start < input.length; start += frame) {
    let energy = 0
    const end = Math.min(input.length, start + frame)
    for (let i = start; i < end; i += 1) energy += input[i] * input[i]
    const rms = Math.sqrt(energy / Math.max(1, end - start))
    const mix = rms < threshold ? Math.max(0.02, 1 - strength) : 1
    for (let i = start; i < end; i += 1) output[i] = input[i] * mix
  }
  return output
}

export function dominantFrequency(samples: Float32Array, sampleRate: number): number {
  const n = Math.min(samples.length, 4096)
  if (n < 32) return 0
  let bestLag = 0
  let best = 0
  const minLag = Math.max(2, Math.floor(sampleRate / 2000))
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 60))
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0
    for (let i = 0; i < n - lag; i += 1) sum += samples[i] * samples[i + lag]
    if (sum > best) {
      best = sum
      bestLag = lag
    }
  }
  return bestLag > 0 ? sampleRate / bestLag : 0
}

export function channelRms(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

export function channelPeak(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
  return peak
}
