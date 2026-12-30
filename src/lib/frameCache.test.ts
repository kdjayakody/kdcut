import { describe, expect, it } from 'vitest'
import { FrameCache } from './frameCache'

function fakeFrame(width = 16, height = 16) {
  let closed = false
  return {
    displayWidth: width,
    displayHeight: height,
    close: () => {
      closed = true
    },
    get closed() {
      return closed
    },
  }
}

describe('FrameCache', () => {
  it('returns a cached frame and counts hits', () => {
    const cache = new FrameCache(1024 * 1024)
    const frame = fakeFrame()
    cache.set('asset-1', 0, frame)
    expect(cache.get('asset-1', 0)).toBe(frame)
    expect(cache.stats().hits).toBe(1)
    expect(cache.get('asset-1', 33333)).toBeNull()
    expect(cache.stats().misses).toBe(1)
  })

  it('closes evicted frames when the budget is exceeded', () => {
    const cache = new FrameCache(16 * 16 * 4 * 2)
    const first = fakeFrame()
    const second = fakeFrame()
    const third = fakeFrame()
    cache.set('a', 0, first)
    cache.set('a', 1, second)
    cache.set('a', 2, third)
    expect(first.closed).toBe(true)
    expect(cache.peek('a', 0)).toBeNull()
    expect(cache.stats().evictions).toBeGreaterThan(0)
    expect(cache.stats().bytes).toBeLessThanOrEqual(cache.budgetBytes)
  })
})
