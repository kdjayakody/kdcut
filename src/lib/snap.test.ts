import { describe, expect, it } from 'vitest'
import { clipSnapTargets, snapToTargets } from './snap'

describe('snapToTargets', () => {
  it('snaps a clip start onto a nearby clip end', () => {
    const result = snapToTargets(4.04, [0, 4, 8], 80, 8)
    expect(result.snapped).toBe(true)
    expect(result.time).toBe(4)
    expect(result.guide).toBe(4)
  })

  it('leaves the time unchanged when nothing is close enough', () => {
    const result = snapToTargets(4.4, [0, 4, 8], 80, 8)
    expect(result.snapped).toBe(false)
    expect(result.time).toBe(4.4)
    expect(result.guide).toBeNull()
  })

  it('collects clip edges, the playhead and time 0', () => {
    expect(clipSnapTargets([{ id: 'a', start: 1, duration: 2 }, { id: 'b', start: 5, duration: 1 }], 3, ['b']))
      .toEqual([0, 3, 1, 3])
  })
})
