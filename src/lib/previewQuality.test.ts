import { describe, expect, it } from 'vitest'
import {
  loadPreviewQuality,
  nextAutoScale,
  previewCanvasSize,
  previewScaleFor,
  savePreviewQuality,
} from './previewQuality'

describe('preview quality', () => {
  it('maps named qualities to internal scale factors', () => {
    expect(previewScaleFor('full')).toBe(1)
    expect(previewScaleFor('half')).toBe(0.5)
    expect(previewScaleFor('quarter')).toBe(0.25)
    expect(previewScaleFor('auto', 0.5)).toBe(0.5)
  })

  it('renders a reduced even canvas and leaves export size unchanged', () => {
    expect(previewCanvasSize(1280, 720, 0.5)).toEqual({ width: 640, height: 360 })
    expect(previewCanvasSize(1280, 720, 1)).toEqual({ width: 1280, height: 720 })
  })

  it('drops Auto quality when frames miss the budget and raises it when smooth', () => {
    expect(nextAutoScale(1, 40, 33)).toBe(0.5)
    expect(nextAutoScale(0.5, 40, 33)).toBe(0.25)
    expect(nextAutoScale(0.25, 10, 33)).toBe(0.5)
    expect(nextAutoScale(0.5, 10, 33)).toBe(1)
  })

  it('remembers the setting locally', () => {
    savePreviewQuality('quarter')
    expect(loadPreviewQuality()).toBe('quarter')
    savePreviewQuality('full')
  })
})
