export function canDeleteFromButton(target: { classList: Pick<DOMTokenList, 'contains'>; ariaPressed: string | null }) {
  return target.classList.contains('clip') && target.ariaPressed === 'true'
}

export type MediaSearchEscapeAction = 'none' | 'clear' | 'close' | 'blur'

/**
 * What Escape in the media search does: clear the query, then — `sheetOpen`, on the phone layout, where the media bin
 * is a sheet over the timeline — close the sheet, else just give the focus back to the timeline.
 */
export function mediaSearchEscapeAction(
  key: string,
  query: string,
  sheetOpen = false,
): MediaSearchEscapeAction {
  if (key !== 'Escape') return 'none'
  if (query) return 'clear'
  return sheetOpen ? 'close' : 'blur'
}
