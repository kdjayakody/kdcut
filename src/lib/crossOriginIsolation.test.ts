import { describe, expect, it } from 'vitest'
import { canUseSharedMemory, isCrossOriginIsolated, wasmThreadCount } from './crossOriginIsolation'

describe('cross-origin isolation', () => {
  it('falls back to one thread when isolation is unavailable', () => {
    if (!isCrossOriginIsolated()) {
      expect(canUseSharedMemory()).toBe(false)
      expect(wasmThreadCount()).toBe(1)
    } else {
      expect(wasmThreadCount()).toBeGreaterThan(1)
    }
  })
})
