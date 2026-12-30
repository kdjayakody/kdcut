import { describe, expect, it } from 'vitest'
import { readWebmDurationSeconds } from './mediaDuration'
import { muxVp8Webm } from './webmMuxer'

describe('muxVp8Webm', () => {
  it('writes a WebM blob whose header duration matches the encoded timeline', async () => {
    const blob = muxVp8Webm({
      width: 16,
      height: 16,
      durationMs: 5000,
      frames: [
        { timestampMs: 0, keyFrame: true, data: new Uint8Array([0, 1, 2, 3]) },
        { timestampMs: 33, keyFrame: false, data: new Uint8Array([4, 5, 6, 7]) },
      ],
    })
    expect(blob.type).toBe('video/webm')
    expect(blob.size).toBeGreaterThan(40)
    expect(readWebmDurationSeconds(await blob.arrayBuffer())).toBeCloseTo(5, 5)
  })
})
