import { describe, expect, it } from 'vitest'
import { exportFrameCount } from './webcodecsExport'

describe('webcodecs export', () => {
  it('encodes one output frame per timestamp at the chosen rate', () => {
    expect(exportFrameCount(4.9, 30)).toBe(147)
    expect(exportFrameCount(1, 24)).toBe(24)
    expect(exportFrameCount(1, 60)).toBe(60)
  })
})
