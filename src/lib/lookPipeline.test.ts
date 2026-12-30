import { describe, expect, it } from 'vitest'
import { analyzeAutoAdjust } from './autoAdjust'
import { applyGrade, gradePixel } from './colorGrade'
import { cloneGrade, DEFAULT_GRADE, sanitizeLook } from './clipLook'
import { applyChromaKey, applyLumaKey, applyShapeMask, processClipImage } from './clipProcess'
import { parseCubeLut, sampleLut } from './cubeLut'
import { layoutSlots } from './layoutPresets'
import { denoiseImageData, noiseVariance } from './videoDenoise'
import { applyFallbackCommand } from '../engine/fallback'
import type { TimelineState } from '../engine/protocol'

function image(width: number, height: number, fill: [number, number, number, number]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0]
    data[i + 1] = fill[1]
    data[i + 2] = fill[2]
    data[i + 3] = fill[3]
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData
}

describe('colour and compositing', () => {
  it('parses a cube LUT and samples the identity corners', () => {
    const lut = parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n')
    expect(lut.size).toBe(2)
    expect(sampleLut(lut.data, lut.size, 1, 0, 0)[0]).toBeCloseTo(1, 5)
  })

  it('raises exposure and keeps a curve adjustment deterministic', () => {
    const grade = { ...cloneGrade(DEFAULT_GRADE), exposure: 1, curve: [{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }] }
    const [r] = gradePixel(0.25, 0.25, 0.25, grade)
    expect(r).toBeGreaterThan(0.25)
    const pixels = image(2, 2, [40, 40, 40, 255])
    applyGrade(pixels, grade)
    expect(pixels.data[0]).toBeGreaterThan(40)
  })

  it('makes lift change dark pixels more than bright pixels', () => {
    const grade = { ...cloneGrade(DEFAULT_GRADE), lift: { r: 0, g: 0, b: 0, master: 0.4 } }
    const dark = gradePixel(0.1, 0.1, 0.1, grade)[0]
    const bright = gradePixel(0.9, 0.9, 0.9, grade)[0]
    expect(dark - 0.1).toBeGreaterThan(bright - 0.9)
  })

  it('keys green and white backgrounds', () => {
    const green = image(1, 1, [0, 255, 0, 255])
    applyChromaKey(green, { enabled: true, color: '#00ff00', similarity: 0.2, smoothness: 0.05, spill: 0.2 })
    expect(green.data[3]).toBeLessThan(20)
    const white = image(1, 1, [250, 250, 250, 255])
    applyLumaKey(white, { enabled: true, mode: 'bright', threshold: 0.8, softness: 0.05, invert: false, showMatte: false })
    expect(white.data[3]).toBeLessThan(20)
  })

  it('feathers an ellipse mask', () => {
    const pixels = image(8, 8, [200, 10, 10, 255])
    applyShapeMask(pixels, { enabled: true, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.5, rotation: 0, feather: 0.2, invert: false })
    expect(pixels.data[3]).toBeLessThan(pixels.data[(4 * 8 + 4) * 4 + 3])
  })

  it('auto adjust lifts an underexposed frame and leaves a balanced one nearly unchanged', () => {
    const dark = analyzeAutoAdjust(image(8, 8, [20, 20, 20, 255]))
    expect(dark.exposure).toBeGreaterThan(0.2)
    const ok = analyzeAutoAdjust(image(8, 8, [115, 115, 115, 255]))
    expect(Math.abs(ok.exposure)).toBeLessThan(0.2)
  })

  it('lays out side-by-side clips', () => {
    const slots = layoutSlots('side-by-side', 2, 1280, 720)
    expect(slots).toHaveLength(2)
    expect(slots[0].x).toBeLessThan(slots[1].x)
  })

  it('denoises a noisy frame', () => {
    const pixels = image(16, 16, [80, 80, 80, 255])
    for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i] = 80 + ((i * 13) % 40)
    const before = noiseVariance(pixels)
    denoiseImageData(pixels, { luma: 1, chroma: 1 })
    expect(noiseVariance(pixels)).toBeLessThan(before)
  })

  it('keeps look data through an update command', () => {
    const state: TimelineState = {
      clips: [{
        id: 'clip',
        trackId: 'track_video',
        kind: 'video',
        name: 'clip',
        start: 0,
        duration: 2,
        trimIn: 0,
        trimOut: 2,
        volume: 1,
        opacity: 1,
      }],
      tracks: [],
      markers: [],
      playhead: 0,
    }
    const look = sanitizeLook({ grade: { ...DEFAULT_GRADE, exposure: 0.5 } })
    const updated = applyFallbackCommand(state, { v: 1, type: 'UpdateClip', clipId: 'clip', patch: { look }, sourceDuration: 2 })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.timeline.clips[0].look?.grade?.exposure).toBeCloseTo(0.5)
  })

  it('processes a clip look without throwing', () => {
    const pixels = image(4, 4, [30, 180, 40, 255])
    const out = processClipImage(pixels, sanitizeLook({ effects: [{ id: '1', type: 'vignette', enabled: true, amount: 0.5 }] }))
    expect(out.data[3]).toBe(255)
  })
})
