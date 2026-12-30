export interface SilenceRange {
  start: number
  end: number
}

export interface SilenceDetectOptions {
  threshold: number
  minDuration: number
  padding: number
}

export const DEFAULT_SILENCE_OPTIONS: SilenceDetectOptions = {
  threshold: 0.02,
  minDuration: 0.35,
  padding: 0.05,
}

export function detectSilenceRanges(
  samples: ArrayLike<number>,
  sampleRate: number,
  options: SilenceDetectOptions = DEFAULT_SILENCE_OPTIONS,
): SilenceRange[] {
  const rate = Math.max(1, sampleRate)
  const threshold = Math.max(0, options.threshold)
  const minDuration = Math.max(0.05, options.minDuration)
  const padding = Math.max(0, options.padding)
  const window = Math.max(1, Math.round(rate * 0.02))
  const ranges: SilenceRange[] = []
  let silentStart: number | null = null
  for (let i = 0; i < samples.length; i += window) {
    let peak = 0
    const end = Math.min(samples.length, i + window)
    for (let j = i; j < end; j += 1) peak = Math.max(peak, Math.abs(samples[j] ?? 0))
    const time = i / rate
    if (peak <= threshold) {
      if (silentStart == null) silentStart = time
    } else if (silentStart != null) {
      const silentEnd = time
      if (silentEnd - silentStart >= minDuration) {
        ranges.push({
          start: Math.max(0, silentStart + padding),
          end: Math.max(silentStart + padding, silentEnd - padding),
        })
      }
      silentStart = null
    }
  }
  if (silentStart != null) {
    const silentEnd = samples.length / rate
    if (silentEnd - silentStart >= minDuration) {
      ranges.push({
        start: Math.max(0, silentStart + padding),
        end: Math.max(silentStart + padding, silentEnd - padding),
      })
    }
  }
  return ranges.filter((range) => range.end - range.start >= 0.05)
}

export function mixToMono(channels: ArrayLike<number>[]): Float32Array {
  const length = channels[0]?.length ?? 0
  const out = new Float32Array(length)
  if (channels.length === 0) return out
  for (let i = 0; i < length; i += 1) {
    let sum = 0
    for (const channel of channels) sum += channel[i] ?? 0
    out[i] = sum / channels.length
  }
  return out
}
