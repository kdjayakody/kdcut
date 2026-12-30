import { clamp } from './time'

export type LayoutMode = 'desktop' | 'tablet' | 'phone'

export const PROJECT_FPS = 30
export const MIN_FRAME_PX = 24
export const DEFAULT_PX_PER_SECOND = 80

/** Highest timeline zoom: about 24 px per frame at the project frame rate. */
export function maxTimelineZoom(fps = PROJECT_FPS): number {
  return Math.max(240, Math.round(MIN_FRAME_PX * fps))
}

export function zoomToSlider(zoom: number, min: number, max: number): number {
  const safeMin = Math.max(min, 0.001)
  const safeMax = Math.max(max, safeMin)
  const clamped = Math.min(safeMax, Math.max(safeMin, zoom))
  if (safeMax === safeMin) return 0
  return Math.log(clamped / safeMin) / Math.log(safeMax / safeMin)
}

export function sliderToZoom(slider: number, min: number, max: number): number {
  const safeMin = Math.max(min, 0.001)
  const safeMax = Math.max(max, safeMin)
  const t = Math.min(1, Math.max(0, slider))
  return safeMin * (safeMax / safeMin) ** t
}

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
  if (mode === 'phone') return 92
  if (mode === 'tablet') return 168
  return 196
}

export function trackLabelText(name: string, mode: LayoutMode): string {
  if (mode === 'desktop') return name
  return name.trim().split(/\s+/)[0] || name
}

/** Keep a marker fully to the right of the sticky track header. */
export function markerLeftPx(time: number, pxPerSecond: number, labelWidth: number, markerWidth: number): number {
  const centered = labelWidth + time * pxPerSecond - markerWidth / 2
  return Math.max(labelWidth, centered)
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
