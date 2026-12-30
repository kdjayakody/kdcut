export const PREVIEW_RATES = [0.25, 0.5, 1, 1.5, 2] as const
export type PreviewRate = (typeof PREVIEW_RATES)[number]

export function isPreviewRate(value: number): value is PreviewRate {
  return (PREVIEW_RATES as readonly number[]).includes(value)
}

export function stepPreviewRate(current: number, direction: 1 | -1): PreviewRate {
  const index = PREVIEW_RATES.findIndex((rate) => rate === current)
  const from = index === -1 ? PREVIEW_RATES.indexOf(1) : index
  const next = Math.min(PREVIEW_RATES.length - 1, Math.max(0, from + direction))
  return PREVIEW_RATES[next]
}

export function advancePlayhead(input: {
  playhead: number
  dt: number
  rate: number
  duration: number
  loop: boolean
}): { playhead: number; playing: boolean; rate: number } {
  const next = input.playhead + input.dt * input.rate
  if (input.rate > 0 && next >= input.duration) {
    if (input.loop && input.duration > 0) {
      const wrapped = next % input.duration
      return { playhead: wrapped, playing: true, rate: input.rate }
    }
    return { playhead: input.duration, playing: false, rate: 1 }
  }
  if (input.rate < 0 && next <= 0) {
    return { playhead: 0, playing: false, rate: 1 }
  }
  return { playhead: next, playing: true, rate: input.rate }
}
