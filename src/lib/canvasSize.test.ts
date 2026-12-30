import { describe, expect, it } from 'vitest'
import { validateCanvasSize } from './canvasSize'

describe('validateCanvasSize', () => {
  it('accepts even sizes in range and rejects invalid ones', () => {
    expect(validateCanvasSize(1080, 1350)).toBeNull()
    expect(validateCanvasSize(15, 720)).toMatch(/at least/)
    expect(validateCanvasSize(1081, 720)).toMatch(/even/)
    expect(validateCanvasSize(5000, 720)).toMatch(/at most/)
    expect(validateCanvasSize(1280.5, 720)).toMatch(/whole numbers/)
  })
})
