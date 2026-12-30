import type { CaptionAnim, TimelineClip } from '../types'

export interface CaptionStyle {
  id: string
  label: string
  fontFamily: string
  fontSize: number
  color: string
  strokeColor: string
  strokeWidth: number
  backgroundColor: string
  highlightColor: string
  captionAnim: CaptionAnim
  y: number
}

export const CAPTION_STYLES: CaptionStyle[] = [
  {
    id: 'boxed',
    label: 'Boxed',
    fontFamily: 'KDCut Sans',
    fontSize: 42,
    color: '#ffffff',
    strokeColor: '#000000',
    strokeWidth: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    highlightColor: '#ffd166',
    captionAnim: 'highlight',
    y: 0.86,
  },
  {
    id: 'karaoke',
    label: 'Karaoke pop',
    fontFamily: 'KDCut Sans',
    fontSize: 48,
    color: '#ffffff',
    strokeColor: '#111111',
    strokeWidth: 6,
    backgroundColor: 'transparent',
    highlightColor: '#ff6b4a',
    captionAnim: 'pop',
    y: 0.82,
  },
  {
    id: 'typewriter',
    label: 'Typewriter',
    fontFamily: 'KDCut Sans',
    fontSize: 40,
    color: '#f8fafc',
    strokeColor: '#0f172a',
    strokeWidth: 4,
    backgroundColor: 'rgba(15,23,42,0.55)',
    highlightColor: '#8ecbff',
    captionAnim: 'typewriter',
    y: 0.84,
  },
  {
    id: 'one-word',
    label: 'One word',
    fontFamily: 'KDCut Sans',
    fontSize: 64,
    color: '#ffffff',
    strokeColor: '#000000',
    strokeWidth: 8,
    backgroundColor: 'transparent',
    highlightColor: '#facc15',
    captionAnim: 'one-word',
    y: 0.5,
  },
]

export function captionStyleById(id: string | undefined): CaptionStyle {
  return CAPTION_STYLES.find((style) => style.id === id) ?? CAPTION_STYLES[0]
}

export function applyCaptionStyle(clip: TimelineClip, style: CaptionStyle): TimelineClip {
  return {
    ...clip,
    caption: true,
    captionStyleId: style.id,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    color: style.color,
    strokeColor: style.strokeColor,
    strokeWidth: style.strokeWidth,
    backgroundColor: style.backgroundColor,
    highlightColor: style.highlightColor,
    captionAnim: style.captionAnim,
    y: style.y,
    textAlign: 'center',
  }
}

export function evenWordTimings(text: string, duration: number): Array<{ text: string; start: number; end: number }> {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const span = Math.max(0.05, duration) / words.length
  return words.map((word, index) => ({
    text: word,
    start: index * span,
    end: (index + 1) * span,
  }))
}
