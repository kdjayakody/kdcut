import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateToneWav } from '../src/lib/wav.ts'

test('writes the nearest whole sample count to the WAV header and payload', async () => {
  for (const [duration, samples] of [[2.3, 101430], [5, 220500], [0, 1], [1.4 / 44100, 1], [1.6 / 44100, 2]]) {
    const wav = generateToneWav(duration)
    const bytes = await wav.arrayBuffer()
    const header = new DataView(bytes)
    assert.equal(wav.type, 'audio/wav')
    assert.equal(bytes.byteLength, 44 + samples * 2, `${duration}s payload`)
    assert.equal(header.getUint32(40, true), samples * 2, `${duration}s data length`)
    assert.equal(header.getUint32(4, true), bytes.byteLength - 8, `${duration}s RIFF length`)
  }
})
