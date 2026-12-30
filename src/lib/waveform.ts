export function peaksFromChannel(channel: Float32Array, buckets: number): Float32Array {
  const count = Math.max(1, Math.floor(buckets))
  const peaks = new Float32Array(count)
  if (channel.length === 0) return peaks
  const bucketSize = channel.length / count
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor(i * bucketSize)
    const end = Math.min(channel.length, Math.floor((i + 1) * bucketSize) || start + 1)
    let peak = 0
    for (let s = start; s < end; s += 1) {
      const value = Math.abs(channel[s] ?? 0)
      if (value > peak) peak = value
    }
    peaks[i] = peak
  }
  return peaks
}

export function mixChannelPeaks(buffer: AudioBuffer, buckets: number): Float32Array {
  const mixed = new Float32Array(buffer.length)
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < data.length; i += 1) {
      mixed[i] += data[i] / buffer.numberOfChannels
    }
  }
  return peaksFromChannel(mixed, buckets)
}

export function slicePeaks(
  peaks: Float32Array,
  trimIn: number,
  trimOut: number,
  duration: number,
): Float32Array {
  if (peaks.length === 0 || duration <= 0) return peaks
  const start = Math.max(0, Math.min(peaks.length - 1, Math.floor((trimIn / duration) * peaks.length)))
  const end = Math.max(start + 1, Math.min(peaks.length, Math.ceil((trimOut / duration) * peaks.length)))
  return peaks.slice(start, end)
}
