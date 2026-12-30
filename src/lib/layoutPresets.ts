export type LayoutPresetId = 'side-by-side' | 'top-bottom' | 'grid' | 'pip-br' | 'pip-bl' | 'pip-tr' | 'pip-tl'

export interface LayoutSlot {
  x: number
  y: number
  scale: number
  crop?: { x: number; y: number; w: number; h: number }
}

export const LAYOUT_PRESETS: Array<{ id: LayoutPresetId; label: string; slots: number }> = [
  { id: 'side-by-side', label: 'Side by side', slots: 2 },
  { id: 'top-bottom', label: 'Top and bottom', slots: 2 },
  { id: 'grid', label: '2×2 grid', slots: 4 },
  { id: 'pip-br', label: 'PiP bottom right', slots: 2 },
  { id: 'pip-bl', label: 'PiP bottom left', slots: 2 },
  { id: 'pip-tr', label: 'PiP top right', slots: 2 },
  { id: 'pip-tl', label: 'PiP top left', slots: 2 },
]

export function layoutSlots(preset: LayoutPresetId, count: number, width: number, height: number): LayoutSlot[] {
  const portrait = height > width
  const used = Math.max(1, Math.min(count, preset === 'grid' ? 4 : 2))
  if (preset === 'side-by-side') {
    if (portrait) {
      return Array.from({ length: used }, (_, index) => ({ x: 0.5, y: used === 1 ? 0.5 : 0.25 + index * 0.5, scale: used === 1 ? 1 : 0.5 }))
    }
    return Array.from({ length: used }, (_, index) => ({ x: used === 1 ? 0.5 : 0.25 + index * 0.5, y: 0.5, scale: used === 1 ? 1 : 0.5 }))
  }
  if (preset === 'top-bottom') {
    return Array.from({ length: used }, (_, index) => ({ x: 0.5, y: used === 1 ? 0.5 : 0.25 + index * 0.5, scale: used === 1 ? 1 : 0.5 }))
  }
  if (preset === 'grid') {
    const cells = [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.25, y: 0.75 },
      { x: 0.75, y: 0.75 },
    ]
    return cells.slice(0, Math.max(used, 1)).map((cell) => ({ ...cell, scale: 0.5 }))
  }
  const corner = {
    'pip-br': { x: 0.78, y: 0.78 },
    'pip-bl': { x: 0.22, y: 0.78 },
    'pip-tr': { x: 0.78, y: 0.22 },
    'pip-tl': { x: 0.22, y: 0.22 },
  }[preset]
  return [
    { x: 0.5, y: 0.5, scale: 1 },
    { x: corner.x, y: corner.y, scale: 0.32 },
  ].slice(0, used)
}
