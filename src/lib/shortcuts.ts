export function canDeleteFromButton(target: { classList: Pick<DOMTokenList, 'contains'>; ariaPressed: string | null }) {
  return target.classList.contains('clip') && target.ariaPressed === 'true'
}

export type MediaSearchEscapeAction = 'none' | 'clear' | 'blur'

export function mediaSearchEscapeAction(key: string, query: string): MediaSearchEscapeAction {
  if (key !== 'Escape') return 'none'
  return query ? 'clear' : 'blur'
}

