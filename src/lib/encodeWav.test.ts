import { describe, expect, it } from 'vitest'
import { wavDurationSeconds } from './encodeWav'

describe('wav encoder helpers', () => {
  it('reads duration from a PCM WAV header', () => {
    const frames = 44100
    const buffer = new ArrayBuffer(44 + frames * 2)
    const view = new DataView(buffer)
    view.setUint16(22, 1, true)
    view.setUint32(24, 44100, true)
    view.setUint32(40, frames * 2, true)
    expect(wavDurationSeconds(buffer)).toBeCloseTo(1)
  })
})
