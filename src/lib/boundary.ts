export function boundaryTime(event: KeyboardEvent, clips: readonly { start: number; duration: number }[]) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target?.isContentEditable || target?.closest?.('input, textarea, select, [role="textbox"]')) return
  if (event.key === 'Home') return 0
  if (event.key === 'End') return clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0)
}
