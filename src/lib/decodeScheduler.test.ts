import { describe, expect, it } from 'vitest'
import { findSampleIndex, keyframeIndexAtOrBefore, type DemuxSample } from './demux/types'
import { DecodeScheduler } from './decodeScheduler'

const samples: DemuxSample[] = [
  { timestampUs: 0, durationUs: 33333, keyFrame: true, data: new Uint8Array() },
  { timestampUs: 33333, durationUs: 33333, keyFrame: false, data: new Uint8Array() },
  { timestampUs: 66666, durationUs: 33333, keyFrame: false, data: new Uint8Array() },
  { timestampUs: 100000, durationUs: 33333, keyFrame: true, data: new Uint8Array() },
]

describe('decode scheduler helpers', () => {
  it('finds the sample at or before a timestamp', () => {
    expect(findSampleIndex(samples, 0)).toBe(0)
    expect(findSampleIndex(samples, 40000)).toBe(1)
    expect(findSampleIndex(samples, 100000)).toBe(3)
  })

  it('walks back to the previous keyframe', () => {
    expect(keyframeIndexAtOrBefore(samples, 2)).toBe(0)
    expect(keyframeIndexAtOrBefore(samples, 3)).toBe(3)
  })

  it('reports cache statistics for debugging', () => {
    const scheduler = new DecodeScheduler(1024)
    const stats = scheduler.stats()
    expect(stats.entries).toBe(0)
    expect(stats.budgetBytes).toBe(1024)
    scheduler.dispose()
  })
})
