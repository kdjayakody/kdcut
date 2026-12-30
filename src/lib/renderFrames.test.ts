import { describe, expect, it } from 'vitest'
import { frameFileName } from './renderFrames'

describe('frame export names', () => {
  it('numbers frames from 0001', () => {
    expect(frameFileName('clip', 0, 'png')).toBe('clip-0001.png')
    expect(frameFileName('clip', 59, 'png')).toBe('clip-0060.png')
  })
})
