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

export function trackLabelWidth(mode: LayoutMode): number {
  if (mode === 'phone') return 52
  if (mode === 'tablet') return 112
  return 148
}

export function trackLabelText(name: string, mode: LayoutMode): string {
  if (mode !== 'phone') return name
  return name.trim().split(/\s+/)[0] || name
}
