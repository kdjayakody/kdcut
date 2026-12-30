import { describe, expect, it } from 'vitest'
import { CLIP_LABELS, clipLabelFor, clipLabelName, contrastRatio, labelTextColor, relativeLuminance, sanitizeLabelNames } from './labels'

describe('clip labels', () => {
  it('keeps text readable on every palette colour', () => {
    for (const label of CLIP_LABELS) {
      expect(contrastRatio(label.hex, labelTextColor(label.hex))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('offers eight distinct colours', () => {
    expect(CLIP_LABELS).toHaveLength(8)
    expect(new Set(CLIP_LABELS.map((label) => label.hex)).size).toBe(8)
  })

  it('finds a palette entry regardless of case and rejects other colours', () => {
    expect(clipLabelFor('#B91C1C')?.id).toBe('red')
    expect(clipLabelFor('#123456')).toBeUndefined()
    expect(clipLabelFor(undefined)).toBeUndefined()
  })

  it('measures luminance from black to white', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6)
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6)
    expect(relativeLuminance('not-a-colour')).toBe(0)
  })

  it('picks dark text for a light colour', () => {
    expect(labelTextColor('#fde68a')).toBe('#111827')
    expect(labelTextColor('#111827')).toBe('#ffffff')
  })

  it('uses custom label names and ignores unknown ids', () => {
    expect(clipLabelName('#b91c1c', { red: 'A-roll' })).toBe('A-roll')
    expect(clipLabelName('#b91c1c')).toBe('Red')
    expect(sanitizeLabelNames({ red: '  Music  ', nope: 'x' })).toEqual({ red: 'Music' })
  })
})
