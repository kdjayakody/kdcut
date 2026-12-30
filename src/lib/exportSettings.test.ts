import { describe, expect, it } from 'vitest'
import {
  defaultExportFileName,
  estimateExportBytes,
  resolveExportSize,
  sanitizeExportFileName,
} from './exportSettings'

describe('export settings', () => {
  it('scales 16:9 projects to the chosen height', () => {
    expect(resolveExportSize('1080p', 1280, 720)).toEqual({ width: 1920, height: 1080 })
    expect(resolveExportSize('720p', 1080, 1920)).toEqual({ width: 720, height: 1280 })
    expect(resolveExportSize('project', 1280, 720)).toEqual({ width: 1280, height: 720 })
  })

  it('estimates size from duration and quality', () => {
    expect(estimateExportBytes(8, 'standard')).toBeGreaterThan(estimateExportBytes(8, 'draft'))
    expect(defaultExportFileName('My Cut', new Date('2026-12-30T00:00:00Z'))).toBe('My-Cut-2026-12-30')
    expect(sanitizeExportFileName('Clip 1.webm', 'webm')).toBe('Clip-1.webm')
  })
})
