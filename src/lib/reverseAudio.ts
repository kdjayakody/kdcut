/** Helpers for playing clip audio backwards without changing pitch. */

export function reverseChannelData(input: Float32Array): Float32Array {
  const output = new Float32Array(input.length)
  for (let i = 0, j = input.length - 1; i < input.length; i += 1, j -= 1) {
    output[i] = input[j]
  }
  return output
}

export function reverseAudioBuffer(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBuffer {
  const reversed = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    reversed.getChannelData(channel).set(reverseChannelData(buffer.getChannelData(channel)))
  }
  return reversed
}

/** Offset into a reversed buffer that matches a forward media timestamp. */
export function reversedBufferOffset(bufferDuration: number, sourceTime: number): number {
  if (!Number.isFinite(bufferDuration) || bufferDuration <= 0) return 0
  const time = Number.isFinite(sourceTime) ? sourceTime : 0
  return Math.min(bufferDuration, Math.max(0, bufferDuration - time))
}

export function reverseCacheKey(assetId: string, sampleRate: number): string {
  return `${assetId}:${sampleRate}`
}
