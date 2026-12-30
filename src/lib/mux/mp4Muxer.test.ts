import { describe, expect, it } from 'vitest'
import { demuxMp4 } from '../demux/mp4Demux'
import { readWebmDurationSeconds } from '../mediaDuration'
import { muxMp4 } from './mp4Muxer'
import { muxWebm } from '../webmMuxer'

describe('container muxers', () => {
  it('writes an MP4 whose movie header reports a finite duration', async () => {
    const blob = muxMp4({
      width: 160,
      height: 120,
      videoSamples: [
        { data: new Uint8Array([0, 0, 0, 1, 0x65, 1, 2, 3]), timestampUs: 0, durationUs: 33_333, keyFrame: true },
        { data: new Uint8Array([0, 0, 0, 1, 0x41, 4, 5, 6]), timestampUs: 33_333, durationUs: 33_333, keyFrame: false },
      ],
    })
    expect(blob.type).toBe('video/mp4')
    const media = demuxMp4(await blob.arrayBuffer())
    expect(media.durationSec).toBeGreaterThan(0.05)
    expect(media.durationSec).toBeLessThan(0.1)
    expect(media.video?.samples.length).toBe(2)
    expect(media.video?.codedWidth).toBe(160)
    expect(media.video?.codedHeight).toBe(120)
  })

  it('writes a WebM whose container duration is present', async () => {
    const blob = muxWebm({
      width: 160,
      height: 120,
      durationMs: 1000,
      videoCodec: 'V_VP9',
      frames: [
        { timestampMs: 0, keyFrame: true, data: new Uint8Array([0, 1, 2, 3]) },
        { timestampMs: 33, keyFrame: false, data: new Uint8Array([4, 5, 6, 7]) },
      ],
    })
    expect(readWebmDurationSeconds(await blob.arrayBuffer())).toBeCloseTo(1, 5)
  })
})
