import { describe, expect, it } from 'vitest'
import { generateToneWav } from './wav'

describe('generateToneWav', () => {
  it('produces a valid PCM WAV header with expected byte length', async () => {
    const blob = generateToneWav(1, 440)
    expect(blob.type).toBe('audio/wav')
    const buffer = await blob.arrayBuffer()
    expect(buffer.byteLength).toBe(44 + 44100 * 2)

    const view = new DataView(buffer)
    const tag = (offset: number) =>
      String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3),
      )

    expect(tag(0)).toBe('RIFF')
    expect(tag(8)).toBe('WAVE')
    expect(tag(12)).toBe('fmt ')
    expect(tag(36)).toBe('data')
    expect(view.getUint32(24, true)).toBe(44100)
    expect(view.getUint16(34, true)).toBe(16)
  })
})
