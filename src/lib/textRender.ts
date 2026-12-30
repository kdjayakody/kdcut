import { bundledFontsReady } from './fonts'
import { evenWordTimings } from './captionStyles'
import { evaluateTextAnimation } from './textAnim'
import { glyphAdvance, measureShaped, shapeText, type ShapedRun } from './textShape'
import type { DrawContext } from './composeFrame'
import type { TimelineClip } from '../types'

function lineAlignOffset(align: TimelineClip['textAlign'], width: number): number {
  if (align === 'left') return 0
  if (align === 'right') return -width
  return -width / 2
}

function drawRuns(
  ctx: DrawContext,
  runs: ShapedRun[],
  originX: number,
  baseline: number,
  fontSize: number,
  fill: string,
  stroke: string | undefined,
  strokeWidth: number,
  reveal: number,
): void {
  const totalGlyphs = runs.reduce((sum, run) => sum + run.glyphs.length, 0)
  const visible = Math.max(0, Math.ceil(totalGlyphs * reveal))
  let drawn = 0
  let penX = originX
  for (const run of runs) {
    const scale = fontSize / run.upem
    for (const glyph of run.glyphs) {
      if (drawn >= visible) return
      const path = run.font.glyphToPath(glyph.glyphId)
      ctx.save()
      ctx.translate(penX + glyph.xOffset * scale, baseline - glyph.yOffset * scale)
      ctx.scale(scale, -scale)
      const outline = new Path2D(path)
      if (stroke && strokeWidth > 0) {
        ctx.lineWidth = strokeWidth / scale
        ctx.strokeStyle = stroke
        ctx.lineJoin = 'round'
        ctx.stroke(outline)
      }
      ctx.fillStyle = fill
      ctx.fill(outline)
      ctx.restore()
      penX += glyphAdvance(run, glyph) * scale
      drawn += 1
    }
  }
}

function fallbackFill(ctx: DrawContext, clip: TimelineClip, text: string, x: number, y: number, fontSize: number): void {
  const family = clip.fontFamily ?? 'KDCut Sans'
  ctx.font = `${clip.fontWeight ?? 700} ${fontSize}px "${family}", "KDCut Sans Sinhala", "KDCut Sans Tamil", sans-serif`
  ctx.textAlign = clip.textAlign ?? 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = clip.strokeWidth ?? Math.max(4, fontSize / 12)
  ctx.strokeStyle = clip.strokeColor ?? 'rgba(0,0,0,0.65)'
  ctx.fillStyle = clip.color ?? '#ffffff'
  const lines = text.split('\n')
  const lineHeight = fontSize * (clip.lineSpacing ?? 1.2)
  const startY = y - ((lines.length - 1) * lineHeight) / 2
  for (let i = 0; i < lines.length; i += 1) {
    const lineY = startY + i * lineHeight
    ctx.strokeText(lines[i], x, lineY)
    ctx.fillText(lines[i], x, lineY)
  }
}

function captionDisplay(clip: TimelineClip, playhead: number): { text: string; highlight?: string } {
  const local = playhead - clip.start
  const words = clip.words && clip.words.length > 0 ? clip.words : evenWordTimings(clip.text ?? '', clip.duration)
  const anim = clip.captionAnim ?? 'highlight'
  if (anim === 'one-word') {
    const current = words.find((word) => local >= word.start && local < word.end) ?? words[words.length - 1]
    return { text: current?.text ?? clip.text ?? '', highlight: clip.highlightColor }
  }
  if (anim === 'typewriter') {
    const shown = words.filter((word) => local >= word.start).map((word) => word.text)
    return { text: shown.join(' ') }
  }
  return { text: clip.text ?? words.map((word) => word.text).join(' ') }
}

export function drawTextClip(
  ctx: DrawContext,
  clip: TimelineClip,
  playhead: number,
  width: number,
  height: number,
): void {
  const anim = evaluateTextAnimation(clip, playhead)
  const caption = clip.caption ? captionDisplay(clip, playhead) : { text: clip.text ?? 'Text' }
  const text = caption.text
  const fontSize = clip.fontSize ?? 48
  const x = (clip.x ?? 0.5) * width + anim.dx
  const y = (clip.y ?? 0.82) * height
  const lines = text.split('\n')
  const lineHeight = fontSize * (clip.lineSpacing ?? 1.2)
  const startY = y - ((lines.length - 1) * lineHeight) / 2
  const bold = (clip.fontWeight ?? 700) >= 600

  ctx.save()
  ctx.globalAlpha *= anim.opacity
  ctx.translate(x, y)
  ctx.scale(anim.scale, anim.scale)
  ctx.translate(-x, -y)

  if (clip.shadowColor) {
    ctx.shadowColor = clip.shadowColor
    ctx.shadowBlur = clip.shadowBlur ?? 8
    ctx.shadowOffsetX = clip.shadowOffsetX ?? 0
    ctx.shadowOffsetY = clip.shadowOffsetY ?? 2
  }

  if (!bundledFontsReady() || typeof Path2D === 'undefined') {
    fallbackFill(ctx, clip, text, x, y, fontSize)
    ctx.restore()
    return
  }

  const shapedLines = lines.map((line) => shapeText(line, clip.fontFamily, bold))
  const widths = shapedLines.map((runs) => measureShaped(runs, fontSize))
  const maxWidth = Math.max(0, ...widths)
  const pad = clip.backgroundPadding ?? 12
  if (clip.backgroundColor && clip.backgroundColor !== 'transparent') {
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = clip.backgroundColor
    const boxX = (clip.textAlign ?? 'center') === 'left' ? x : (clip.textAlign === 'right' ? x - maxWidth : x - maxWidth / 2)
    ctx.fillRect(boxX - pad, startY - fontSize / 2 - pad, maxWidth + pad * 2, lineHeight * lines.length + pad * 2)
    ctx.restore()
  }

  const local = playhead - clip.start
  const words = clip.words && clip.words.length > 0 ? clip.words : evenWordTimings(clip.text ?? '', clip.duration)
  const active = words.find((word) => local >= word.start && local < word.end)

  for (let i = 0; i < lines.length; i += 1) {
    const runs = shapedLines[i]
    const lineWidth = widths[i]
    const origin = x + lineAlignOffset(clip.textAlign ?? 'center', lineWidth)
    const baseline = startY + i * lineHeight + fontSize * 0.35
    if (clip.caption && (clip.captionAnim ?? 'highlight') === 'highlight' && active && lines.length === 1) {
      const tokens = lines[i].split(/(\s+)/)
      let cursor = origin
      for (const token of tokens) {
        const tokenRuns = shapeText(token, clip.fontFamily, bold)
        const tokenWidth = measureShaped(tokenRuns, fontSize)
        const fill = token.trim() === active.text.trim() ? (clip.highlightColor ?? '#ffd166') : (clip.color ?? '#ffffff')
        const scale = clip.captionAnim === 'pop' && token.trim() === active.text.trim() ? 1.12 : 1
        ctx.save()
        ctx.translate(cursor + tokenWidth / 2, baseline)
        ctx.scale(scale, scale)
        ctx.translate(-(cursor + tokenWidth / 2), -baseline)
        drawRuns(ctx, tokenRuns, cursor, baseline, fontSize, fill, clip.strokeColor, clip.strokeWidth ?? 0, anim.reveal)
        ctx.restore()
        cursor += tokenWidth
      }
    } else {
      const fill = caption.highlight ?? clip.color ?? '#ffffff'
      const pop = clip.caption && clip.captionAnim === 'pop' ? 1.08 : 1
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(pop, pop)
      ctx.translate(-x, -y)
      drawRuns(ctx, runs, origin, baseline, fontSize, fill, clip.strokeColor ?? 'rgba(0,0,0,0.65)', clip.strokeWidth ?? Math.max(3, fontSize / 14), anim.reveal)
      ctx.restore()
    }
  }
  ctx.restore()
}

export function drawShapeClip(
  ctx: DrawContext,
  clip: TimelineClip,
  width: number,
  height: number,
): void {
  if (!clip.shape) return
  const x = (clip.x ?? 0.5) * width
  const y = (clip.y ?? 0.5) * height
  const size = 80 * (clip.scale ?? 1)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(((clip.rotation ?? 0) * Math.PI) / 180)
  ctx.fillStyle = clip.color ?? '#ff6b4a'
  ctx.strokeStyle = clip.strokeColor ?? '#111111'
  ctx.lineWidth = clip.strokeWidth ?? 3
  if (clip.shape === 'rect') {
    ctx.fillRect(-size, -size * 0.6, size * 2, size * 1.2)
    ctx.strokeRect(-size, -size * 0.6, size * 2, size * 1.2)
  } else if (clip.shape === 'ellipse') {
    ctx.beginPath()
    ctx.ellipse(0, 0, size, size * 0.7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  } else if (clip.shape === 'line') {
    ctx.beginPath()
    ctx.moveTo(-size, 0)
    ctx.lineTo(size, 0)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(-size, -size * 0.25)
    ctx.lineTo(size * 0.3, -size * 0.25)
    ctx.lineTo(size * 0.3, -size * 0.55)
    ctx.lineTo(size, 0)
    ctx.lineTo(size * 0.3, size * 0.55)
    ctx.lineTo(size * 0.3, size * 0.25)
    ctx.lineTo(-size, size * 0.25)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}
