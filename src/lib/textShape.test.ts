import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Blob, Buffer, Face, Font, shape } from 'harfbuzzjs'
import { describe, expect, it } from 'vitest'

function glyphCount(file: string, text: string): number {
  const bytes = readFileSync(resolve(file))
  const blob = new Blob(bytes)
  const face = new Face(blob)
  const font = new Font(face)
  const buffer = new Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  shape(font, buffer)
  return buffer.getGlyphInfos().length
}

describe('HarfBuzz shaping', () => {
  it('shapes Sinhala conjuncts and ZWJ sequences into fewer glyphs than code points', () => {
    const text = 'ශ්‍රී'
    expect([...text].length).toBeGreaterThan(2)
    expect(glyphCount('public/fonts/NotoSansSinhala-Regular.ttf', text)).toBeLessThan([...text].length)
  })

  it('shapes Tamil text with the bundled Tamil font', () => {
    expect(glyphCount('public/fonts/NotoSansTamil-Regular.ttf', 'வணக்கம்')).toBeGreaterThan(0)
  })

  it('keeps a positive advance for the Sinhala left vowel sign', () => {
    const bytes = readFileSync(resolve('public/fonts/NotoSansSinhala-Regular.ttf'))
    const face = new Face(new Blob(bytes))
    const font = new Font(face)
    font.setScale(face.upem, face.upem)
    expect(font.glyphHAdvance(font.glyph('ෝ'.codePointAt(0) ?? 0) ?? 0)).toBeGreaterThan(0)
    const buffer = new Buffer()
    buffer.addText('කේ')
    buffer.guessSegmentProperties()
    shape(font, buffer)
    const first = buffer.getGlyphInfos()[0]
    expect(font.glyphHAdvance(first.codepoint)).toBeGreaterThan(0)
  })
})
