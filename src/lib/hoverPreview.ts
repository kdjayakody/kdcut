const STORAGE_KEY = 'kdcut.hoverPreview'

export function loadHoverPreviewEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === '0') return false
    return true
  } catch {
    return true
  }
}

export function saveHoverPreviewEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Ignore storage failures; the setting stays in memory for this session.
  }
}

export function hoverTimeFromPointer(clientX: number, scrollLeft: number, labelWidth: number, originLeft: number, pxPerSecond: number): number {
  const x = clientX - originLeft + scrollLeft - labelWidth
  return Math.max(0, x / Math.max(1, pxPerSecond))
}
