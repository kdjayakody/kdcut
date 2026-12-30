/** Time-stretch audio without changing its pitch (WSOLA). */

const FRAME = 1024
const SEARCH = 192

function hannWindow(size: number): Float32Array {
  const window = new Float32Array(size)
  for (let i = 0; i < size; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)
  }
  return window
}

/**
 * Returns channels whose length is about input length / speed.
 * speed > 1 makes the audio shorter; speed < 1 makes it longer. Pitch stays the same.
 */
export function timeStretchChannels(channels: Float32Array[], speed: number): Float32Array[] {
  const inputLength = channels[0]?.length ?? 0
  if (inputLength === 0 || !Number.isFinite(speed) || speed <= 0 || Math.abs(speed - 1) < 1e-4) {
    return channels.map((channel) => channel.slice())
  }
  const outputLength = Math.max(1, Math.round(inputLength / speed))
  const frame = Math.min(FRAME, Math.max(64, inputLength))
  const synthHop = Math.max(16, Math.round(frame / 4))
  const analysisHop = synthHop * speed
  const overlap = frame - synthHop
  const window = hannWindow(frame)
  const outputs = channels.map(() => new Float32Array(outputLength + frame))
  const norm = new Float32Array(outputLength + frame)
  const reference = channels.length === 1
    ? channels[0]
    : (() => {
        const mix = new Float32Array(inputLength)
        for (const channel of channels) {
          for (let i = 0; i < inputLength; i += 1) mix[i] += channel[i]
        }
        return mix
      })()

  let outPos = 0
  let expected = 0
  let previous = 0
  let first = true
  while (outPos < outputLength) {
    let best = Math.round(expected)
    if (!first && inputLength > frame) {
      const target = previous + synthHop
      const from = Math.max(0, Math.round(expected) - SEARCH)
      const to = Math.min(inputLength - frame, Math.round(expected) + SEARCH)
      let bestScore = -Infinity
      for (let candidate = from; candidate <= to; candidate += 1) {
        let score = 0
        let energy = 1e-9
        for (let i = 0; i < overlap; i += 2) {
          const a = reference[candidate + i] ?? 0
          const b = target + i < inputLength ? reference[target + i] : 0
          score += a * b
          energy += a * a
        }
        score /= Math.sqrt(energy)
        if (score > bestScore) {
          bestScore = score
          best = candidate
        }
      }
    }
    best = Math.max(0, Math.min(best, Math.max(0, inputLength - 1)))
    for (let c = 0; c < channels.length; c += 1) {
      const src = channels[c]
      const dst = outputs[c]
      for (let i = 0; i < frame; i += 1) {
        const s = best + i
        if (s >= inputLength) break
        dst[outPos + i] += src[s] * window[i]
      }
    }
    for (let i = 0; i < frame; i += 1) norm[outPos + i] += window[i]
    previous = best
    first = false
    outPos += synthHop
    expected += analysisHop
    if (expected >= inputLength) break
  }

  return outputs.map((channel) => {
    const trimmed = channel.slice(0, outputLength)
    for (let i = 0; i < outputLength; i += 1) {
      if (norm[i] > 1e-3) trimmed[i] /= norm[i]
    }
    return trimmed
  })
}

export function timeStretchBuffer(ctx: BaseAudioContext, buffer: AudioBuffer, speed: number): AudioBuffer {
  const channels: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c))
  const stretched = timeStretchChannels(channels, speed)
  const length = Math.max(1, stretched[0]?.length ?? 1)
  const out = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate)
  for (let c = 0; c < stretched.length; c += 1) out.getChannelData(c).set(stretched[c])
  return out
}
