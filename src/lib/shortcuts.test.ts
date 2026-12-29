import { describe, expect, it } from 'vitest'
import { canDeleteFromButton, mediaSearchEscapeAction } from './shortcuts'

describe('canDeleteFromButton', () => {
  it('allows delete when a selected clip button is focused', () => {
    expect(
      canDeleteFromButton({
        classList: { contains: (name: string) => name === 'clip' },
        ariaPressed: 'true',
      }),
    ).toBe(true)
  })
})

describe('mediaSearchEscapeAction', () => {
  it('clears search on first escape when query is not empty', () => {
    expect(mediaSearchEscapeAction('Escape', 'cat')).toBe('clear')
  })

  it('returns focus to timeline on escape when query is empty', () => {
    expect(mediaSearchEscapeAction('Escape', '')).toBe('blur')
  })

  it('closes the media sheet on escape when the query is empty and the sheet is open', () => {
    expect(mediaSearchEscapeAction('Escape', '', true)).toBe('close')
  })

  it('clears the query before closing the sheet', () => {
    expect(mediaSearchEscapeAction('Escape', 'cat', true)).toBe('clear')
  })

  it('ignores other keys', () => {
    expect(mediaSearchEscapeAction('Enter', 'cat')).toBe('none')
  })
})
