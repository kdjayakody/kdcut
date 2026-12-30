import { describe, expect, it } from 'vitest'
import { planTargetSize, retryVideoBitrate, targetBytesFromMegabytes } from './targetSize'

describe('target file size', () => {
  it('fits a one-minute export under 10 MB with audio reserved', () => {
    const plan = planTargetSize({
      durationSec: 60,
      targetBytes: targetBytesFromMegabytes(10),
      width: 1280,
      height: 720,
      frameRate: 30,
    })
    expect(plan.impossible).toBe(false)
    expect(plan.estimatedBytes).toBeLessThanOrEqual(targetBytesFromMegabytes(10))
    expect(plan.videoBitrate).toBeGreaterThan(250_000)
    expect(plan.audioBitrate).toBe(128_000)
  })

  it('warns about impossible targets before encoding starts', () => {
    const plan = planTargetSize({
      durationSec: 60,
      targetBytes: targetBytesFromMegabytes(0.2),
      width: 1920,
      height: 1080,
      frameRate: 30,
    })
    expect(plan.impossible).toBe(true)
    expect(plan.warning).toMatch(/too small/)
  })

  it('disables the option when the encoder cannot control bitrate', () => {
    const plan = planTargetSize({
      durationSec: 10,
      targetBytes: targetBytesFromMegabytes(10),
      width: 1280,
      height: 720,
      frameRate: 30,
      bitrateControl: false,
    })
    expect(plan.impossible).toBe(true)
    expect(plan.warning).toMatch(/bitrate/)
  })

  it('lowers bitrate for a single retry when the first file is oversized', () => {
    const plan = planTargetSize({
      durationSec: 60,
      targetBytes: targetBytesFromMegabytes(10),
      width: 1280,
      height: 720,
      frameRate: 30,
    })
    expect(retryVideoBitrate(plan, plan.targetBytes + 500_000)).toBeLessThan(plan.videoBitrate)
    expect(retryVideoBitrate(plan, plan.targetBytes - 10)).toBe(plan.videoBitrate)
  })
})
