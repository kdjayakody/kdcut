export interface MinimapWindow {
  start: number
  end: number
}

export function projectLength(duration: number): number {
  return Math.max(1, duration)
}

export function visibleWindow(scrollLeft: number, viewportWidth: number, pxPerSecond: number, duration: number): MinimapWindow {
  const length = projectLength(duration)
  const zoom = Math.max(1, pxPerSecond)
  const start = Math.max(0, scrollLeft / zoom)
  const visible = Math.max(0.05, viewportWidth / zoom)
  return { start, end: Math.min(length, start + visible) }
}

export function windowFromPointer(x: number, width: number, duration: number, visible: number): MinimapWindow {
  const length = projectLength(duration)
  const span = Math.min(length, Math.max(0.05, visible))
  const center = (x / Math.max(1, width)) * length
  const start = Math.max(0, Math.min(length - span, center - span / 2))
  return { start, end: start + span }
}

export function zoomFromWindow(window: MinimapWindow, viewportWidth: number, minZoom: number, maxZoom: number): number {
  const span = Math.max(0.05, window.end - window.start)
  const zoom = viewportWidth / span
  return Math.max(minZoom, Math.min(maxZoom, zoom))
}

export function scrollFromWindow(window: MinimapWindow, pxPerSecond: number): number {
  return Math.max(0, window.start * pxPerSecond)
}
