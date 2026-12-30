import { describe, expect, it } from 'vitest'
import { describeExportRange, exportMenuHint, markedExportRange } from './exportRange'

describe('export range', () => {
  it('uses the full timeline when in or out is missing', () => {
    const range = markedExportRange(null, 2, 8)
    expect(range.marked).toBe(false)
    expect(range.start).toBe(0)
    expect(range.end).toBe(8)
    expect(exportMenuHint(range, 'WebM or MP4')).toContain('Full timeline')
  })

  it('describes a marked in/out range', () => {
    const range = markedExportRange(0, 2, 8)
    expect(range.marked).toBe(true)
    expect(range.duration).toBeCloseTo(2, 8)
    expect(describeExportRange(range)).toBe('In/Out: 0.00 s – 2.00 s (2.00 s)')
    expect(exportMenuHint(range, 'WebM or MP4')).toContain('Marked range 0.00 s – 2.00 s')
  })
})
