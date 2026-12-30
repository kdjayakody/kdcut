import { describe, expect, it } from 'vitest'
import { estimateRemainingMs, formatElapsed } from './exportProgress'

describe('export progress', () => {
  it('formats elapsed time and estimates remaining time from progress', () => {
    expect(formatElapsed(65000)).toBe('1:05')
    expect(estimateRemainingMs(10000, 0.25)).toBe(30000)
    expect(estimateRemainingMs(10000, 0)).toBeNull()
  })
})
