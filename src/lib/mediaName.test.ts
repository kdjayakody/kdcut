import { describe, expect, it } from 'vitest'
import { fitMediaName, nameParts } from './mediaName'

describe('media names', () => {
  it('keeps separators and makes them preferred breaks', () => {
    expect(nameParts('sample-demo_take 12.webm')).toEqual(['sample-', 'demo_', 'take ', '12.', 'webm'])
  })

  it('does not shorten a name that already fits', () => {
    expect(fitMediaName('sample-demo.webm', () => true)).toBe('sample-demo.webm')
  })

  it('keeps the beginning and the full extension when the middle is shortened', () => {
    const name = 'very-long-media-file-name-with-useful-suffix-take-12.webm'
    const display = fitMediaName(name, (candidate) => candidate.length <= 24)
    expect(display).toMatch(/^very-long-.*….*12\.webm$/)
    expect(display.length).toBeLessThanOrEqual(24)
  })

  it('does not split emoji or combining characters', () => {
    expect(fitMediaName('👩‍💻ábcdefghij.png', (candidate) => [...candidate].length <= 9)).toBe('👩‍💻….png')
  })
})
