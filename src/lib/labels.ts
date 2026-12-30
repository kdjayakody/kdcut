// Colour labels for timeline clips (#231). A fixed palette, so a project's
// clips stay readable and the label means the same thing in every session.
// The hexes are dark enough to carry white text: `labelTextColor` checks the
// contrast rather than assuming it.

export interface ClipLabel {
  id: string
  name: string
  hex: string
}

export const CLIP_LABELS: readonly ClipLabel[] = [
  { id: 'red', name: 'Red', hex: '#b91c1c' },
  { id: 'orange', name: 'Orange', hex: '#c2410c' },
  { id: 'amber', name: 'Amber', hex: '#a16207' },
  { id: 'green', name: 'Green', hex: '#15803d' },
  { id: 'teal', name: 'Teal', hex: '#0f766e' },
  { id: 'blue', name: 'Blue', hex: '#1d4ed8' },
  { id: 'violet', name: 'Violet', hex: '#6d28d9' },
  { id: 'pink', name: 'Pink', hex: '#be185d' },
]

const DARK_TEXT = '#111827'
const LIGHT_TEXT = '#ffffff'

function channel(value: number): number {
  const scaled = value / 255
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return 0
  const value = Number.parseInt(match[1], 16)
  const red = channel((value >> 16) & 0xff)
  const green = channel((value >> 8) & 0xff)
  const blue = channel(value & 0xff)
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG contrast ratio between two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

/** The text colour to use on a clip block of `hex`. */
export function labelTextColor(hex: string): string {
  return contrastRatio(hex, LIGHT_TEXT) >= contrastRatio(hex, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT
}

/** The palette entry for a stored colour, or undefined when it is not one. */
export function clipLabelFor(hex: string | undefined): ClipLabel | undefined {
  if (!hex) return undefined
  const wanted = hex.toLowerCase()
  return CLIP_LABELS.find((label) => label.hex.toLowerCase() === wanted)
}

export function clipLabelName(hex: string | undefined, names?: Record<string, string>): string {
  const label = clipLabelFor(hex)
  if (!label) return 'Unlabelled'
  const custom = names?.[label.id]?.trim()
  return custom || label.name
}

export function sanitizeLabelNames(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const next: Record<string, string> = {}
  for (const label of CLIP_LABELS) {
    const raw = (value as Record<string, unknown>)[label.id]
    if (typeof raw === 'string' && raw.trim()) next[label.id] = raw.trim().slice(0, 40)
  }
  return Object.keys(next).length > 0 ? next : undefined
}
