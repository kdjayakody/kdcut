import type { TimelineClip } from '../types'

export interface TextBox {
  clipId: string
  x: number
  y: number
  w: number
  h: number
}

export function textClipBox(clip: TimelineClip, width: number, height: number, measure: (text: string, fontSize: number) => number): TextBox {
  const text = clip.text ?? 'Text'
  const fontSize = clip.fontSize ?? 48
  const lines = text.split('\n')
  const lineHeight = fontSize * 1.2
  const maxWidth = Math.max(...lines.map((line) => measure(line, fontSize)), fontSize)
  const boxW = maxWidth / width
  const boxH = (lines.length * lineHeight) / height
  const cx = clip.x ?? 0.5
  const cy = clip.y ?? 0.82
  return { clipId: clip.id, x: cx - boxW / 2, y: cy - boxH / 2, w: boxW, h: boxH }
}

export function hitTextClip(boxes: TextBox[], nx: number, ny: number): TextBox | null {
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i]
    if (nx >= box.x && nx <= box.x + box.w && ny >= box.y && ny <= box.y + box.h) return box
  }
  return null
}
