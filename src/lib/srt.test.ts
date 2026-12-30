import { describe, expect, it } from 'vitest'
import { parseSrt } from './srt'

describe('parseSrt', () => {
  it('reads numbered cues, strips tags, and skips broken blocks', () => {
    const cues = parseSrt(`1
00:00:01,000 --> 00:00:03,500
Hello <b>world</b>

2
00:00:04.000 --> 00:00:05.000
Second line
continues

not a cue
`)
    expect(cues).toEqual([
      { start: 1, end: 3.5, text: 'Hello world' },
      { start: 4, end: 5, text: 'Second line\ncontinues' },
    ])
  })
})
