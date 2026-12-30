import { describe, expect, it } from 'vitest'
import { parseGotoTime } from './gotoTime'

const opts = { playhead: 4, duration: 20, fps: 30 }

describe('parseGotoTime', () => {
  it('accepts HH:MM:SS:FF, MM:SS and plain seconds', () => {
    expect(parseGotoTime('00:00:05:00', opts)).toEqual({ ok: true, time: 5 })
    expect(parseGotoTime('1:30', opts)).toEqual({ ok: true, time: 20 })
    expect(parseGotoTime('12.5', opts)).toEqual({ ok: true, time: 12.5 })
  })

  it('moves relatively from the playhead and clamps to the timeline', () => {
    expect(parseGotoTime('+2', opts)).toEqual({ ok: true, time: 6 })
    expect(parseGotoTime('-10', opts)).toEqual({ ok: true, time: 0 })
    expect(parseGotoTime('99', opts)).toEqual({ ok: true, time: 20 })
  })

  it('rejects invalid input', () => {
    expect(parseGotoTime('', opts).ok).toBe(false)
    expect(parseGotoTime('soon', opts).ok).toBe(false)
    expect(parseGotoTime('00:00:00:40', opts).ok).toBe(false)
  })
})
