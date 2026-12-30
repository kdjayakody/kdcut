import { Blob as HbBlob, Buffer, Face, Font, shape } from 'harfbuzzjs'
import { fontForScript, getFontBytes, splitScriptRuns, type ScriptKind } from './fonts'

export interface ShapedGlyph {
  glyphId: number
  xAdvance: number
  yAdvance: number
  xOffset: number
  yOffset: number
  cluster: number
  fontKey: string
}

export interface ShapedRun {
  glyphs: ShapedGlyph[]
  width: number
  upem: number
  font: Font
}

const fontCache = new Map<string, { font: Font; upem: number }>()

function hbFont(family: string, bold: boolean): { font: Font; upem: number } | null {
  const key = `${family}:${bold ? 'bold' : 'regular'}`
  const cached = fontCache.get(key)
  if (cached) return cached
  const bytes = getFontBytes(family, bold)
  if (!bytes) return null
  const blob = new HbBlob(bytes)
  const face = new Face(blob)
  const font = new Font(face)
  font.setScale(face.upem || 1000, face.upem || 1000)
  const packed = { font, upem: face.upem || 1000 }
  fontCache.set(key, packed)
  return packed
}

export function glyphAdvance(run: ShapedRun, glyph: ShapedGlyph): number {
  if (glyph.xAdvance !== 0 || glyph.xOffset !== 0 || glyph.yOffset !== 0) return glyph.xAdvance
  const fontAdvance = run.font.glyphHAdvance(glyph.glyphId)
  return fontAdvance > 0 ? fontAdvance : 0
}

export function shapeText(text: string, preferredFamily: string | undefined, bold: boolean): ShapedRun[] {
  const runs = splitScriptRuns(text)
  const shaped: ShapedRun[] = []
  for (const run of runs) {
    const bundled = fontForScript(run.script as ScriptKind, preferredFamily)
    const family = preferredFamily && getFontBytes(preferredFamily, bold) ? preferredFamily : bundled.family
    const packed = hbFont(family, bold) ?? hbFont(bundled.family, bold)
    if (!packed) continue
    const buffer = new Buffer()
    buffer.addText(run.text)
    buffer.guessSegmentProperties()
    shape(packed.font, buffer)
    const infos = buffer.getGlyphInfos()
    const positions = buffer.getGlyphPositions()
    const glyphs: ShapedGlyph[] = infos.map((info, index) => ({
      glyphId: info.codepoint,
      xAdvance: positions[index]?.xAdvance ?? 0,
      yAdvance: positions[index]?.yAdvance ?? 0,
      xOffset: positions[index]?.xOffset ?? 0,
      yOffset: positions[index]?.yOffset ?? 0,
      cluster: info.cluster,
      fontKey: `${family}:${bold ? 'bold' : 'regular'}`,
    }))
    const shapedRun = { glyphs, width: 0, upem: packed.upem, font: packed.font }
    shapedRun.width = glyphs.reduce((sum, glyph) => sum + glyphAdvance(shapedRun, glyph), 0)
    shaped.push(shapedRun)
  }
  return shaped
}

export function measureShaped(runs: ShapedRun[], fontSize: number): number {
  return runs.reduce((sum, run) => sum + (run.width * fontSize) / run.upem, 0)
}
