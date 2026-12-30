import { describe, expect, it } from 'vitest'
import { readWebmDurationSeconds } from './mediaDuration'
import { muxWebm } from './webmMuxer'
import { finalizeRecordedWebm } from './webmFinalize'

describe('finalizeRecordedWebm', () => {
  it('writes duration and cues into a WebM that omitted them', async () => {
    const recorded = muxWebm({
      width: 16,
      height: 16,
      durationMs: 2000,
      frames: [
        { timestampMs: 0, keyFrame: true, data: new Uint8Array([0, 1, 2, 3]) },
        { timestampMs: 40, keyFrame: false, data: new Uint8Array([4, 5, 6, 7]) },
      ],
      includeDuration: false,
      includeCues: false,
    })
    expect(readWebmDurationSeconds(await recorded.arrayBuffer())).toBeNull()

    const finalized = await finalizeRecordedWebm(recorded, 2)
    const buffer = await finalized.arrayBuffer()
    expect(readWebmDurationSeconds(buffer)).toBeCloseTo(2, 3)
    const view = new Uint8Array(buffer)
    let hasCues = false
    for (let i = 0; i < view.length - 3; i += 1) {
      if (view[i] === 0x1c && view[i + 1] === 0x53 && view[i + 2] === 0xbb && view[i + 3] === 0x6b) hasCues = true
    }
    expect(hasCues).toBe(true)
  })
})
