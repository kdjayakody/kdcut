import { clamp } from './time'

export type LayoutMode = 'desktop' | 'tablet' | 'phone'

export function layoutModeForSize(width: number, height: number): LayoutMode {
  if (width <= 767 || (height <= 500 && width <= 980)) return 'phone'
  if (width <= 900) return 'tablet'
  return 'desktop'
}

export function pinchZoom(
  startDistance: number,
  currentDistance: number,
  startZoom: number,
  min: number,
  max: number,
): number {
  if (startDistance <= 0) return clamp(startZoom, min, max)
  return clamp(startZoom * (currentDistance / startDistance), min, max)
}

/** Positions are relative to the time lanes, excluding the sticky track labels. */
export function zoomScrollLeft(
  time: number,
  zoom: number,
  nextZoom: number,
  scrollLeft: number,
  visibleWidth: number,
): number {
  const x = time * zoom - scrollLeft
  // If the playhead is offscreen, bring it back to the center.
  const anchorX = x >= 0 && x < visibleWidth ? x : visibleWidth / 2
  return Math.max(0, time * nextZoom - anchorX)
}

export function trackLabelWidth(mode: LayoutMode): number {
  if (mode === 'phone') return 52
  if (mode === 'tablet') return 112
  return 148
}

export function trackLabelText(name: string, mode: LayoutMode): string {
  if (mode !== 'phone') return name
  return name.trim().split(/\s+/)[0] || name
}

const WHEEL_LINE_PX = 40

/**
 * Computes the horizontal pixel delta to add to `scrollLeft` for a timeline wheel event,
 * or `null` when the browser should handle the wheel event natively.
 */
export function timelineWheelScrollDelta(input: {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey?: boolean
  scrollHeight: number
  clientHeight: number
  scrollWidth: number
  clientWidth: number
}): number | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null
  if (input.deltaX !== 0 || input.deltaY === 0) return null
  if (input.scrollWidth <= input.clientWidth) return null

  const hasVerticalOverflow = input.scrollHeight > input.clientHeight
  if (hasVerticalOverflow && !input.shiftKey) return null

  if (input.deltaMode === 1) return input.deltaY * WHEEL_LINE_PX
  if (input.deltaMode === 2) return input.deltaY * Math.max(input.clientWidth, 1)
  return input.deltaY
}
