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

  it('ignores other keys', () => {
    expect(mediaSearchEscapeAction('Enter', 'cat')).toBe('none')
  })
})
