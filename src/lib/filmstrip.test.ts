import { describe, expect, it } from 'vitest'
import { filmstripCount, filmstripTimes, nearestFilmstripFrame } from './filmstrip'

describe('filmstrip layout', () => {
  it('spaces sample times across the trimmed range', () => {
    expect(filmstripTimes(1, 5, 3)).toEqual([1, 3, 5])
  })

  it('grows the thumbnail count with clip width', () => {
    expect(filmstripCount(40)).toBe(1)
    expect(filmstripCount(240)).toBeGreaterThan(2)
  })

  it('picks the nearest cached frame for a source time', () => {
    const frames = [
      { time: 0, url: 'a' },
      { time: 2, url: 'b' },
      { time: 4, url: 'c' },
    ]
    expect(nearestFilmstripFrame(frames, 2.2)?.url).toBe('b')
  })
})
