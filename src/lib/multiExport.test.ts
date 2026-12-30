import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EXPORT_TARGETS,
  exportTargetFileName,
  framingForTarget,
  queueProgress,
  withTargetFraming,
} from './multiExport'

describe('multi-target export', () => {
  it('names each version with an aspect suffix', () => {
    expect(exportTargetFileName('cut.mp4', DEFAULT_EXPORT_TARGETS[1])).toBe('cut-9x16.mp4')
  })

  it('keeps framing overrides per target', () => {
    const clip = withTargetFraming({ x: 0.5, y: 0.5, scale: 1 } as { x: number; y: number; scale: number; targetFraming?: Record<string, { x: number; y: number; scale: number }> }, 'shorts', { x: 0.4, y: 0.5, scale: 1.2 })
    expect(framingForTarget(clip, 'shorts')).toEqual({ x: 0.4, y: 0.5, scale: 1.2 })
    expect(framingForTarget(clip, 'youtube')).toEqual({ x: 0.5, y: 0.5, scale: 1 })
  })

  it('averages queue progress across items', () => {
    expect(queueProgress([
      { id: 'a', progress: 1, status: 'done' },
      { id: 'b', progress: 0.5, status: 'running' },
    ])).toBe(0.75)
  })
})
