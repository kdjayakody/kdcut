export function generateToneWav(durationSec: number, frequency = 196): Blob {
  const sampleRate = 44100
  const samples = Math.max(1, Math.floor(durationSec * sampleRate))
  const buffer = new ArrayBuffer(44 + samples * 2)
  const view = new DataView(buffer)

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, samples * 2, true)

  for (let i = 0; i < samples; i += 1) {
    const t = i / sampleRate
    const fadeIn = Math.min(1, t / 0.25)
    const fadeOut = Math.min(1, (durationSec - t) / 0.4)
    const envelope = Math.max(0, fadeIn * fadeOut)
    const tone =
      Math.sin(2 * Math.PI * frequency * t) * 0.16 +
      Math.sin(2 * Math.PI * frequency * 1.5 * t) * 0.05
    const sample = Math.max(-1, Math.min(1, tone * envelope))
    view.setInt16(44 + i * 2, sample * 32767, true)
  }

  return new Blob([buffer], { type: 'audio/wav' })
}
