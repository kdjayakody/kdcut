import { assetUrl } from './fonts'

export interface BundledSticker {
  id: string
  name: string
  src: string
}

export const BUNDLED_STICKERS: BundledSticker[] = [
  { id: 'star', name: 'Star', src: 'stickers/star.svg' },
  { id: 'heart', name: 'Heart', src: 'stickers/heart.svg' },
  { id: 'check', name: 'Check', src: 'stickers/check.svg' },
  { id: 'burst', name: 'Burst', src: 'stickers/burst.svg' },
  { id: 'arrow', name: 'Arrow sticker', src: 'stickers/arrow.svg' },
  { id: 'speech', name: 'Speech bubble', src: 'stickers/speech.svg' },
]

export const SHAPE_LIBRARY = [
  { id: 'rect', name: 'Rectangle' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'arrow', name: 'Arrow' },
  { id: 'line', name: 'Line' },
] as const

export function stickerUrl(sticker: BundledSticker): string {
  return assetUrl(sticker.src)
}

export function searchStickers(query: string): BundledSticker[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return BUNDLED_STICKERS
  return BUNDLED_STICKERS.filter((item) => item.name.toLowerCase().includes(needle) || item.id.includes(needle))
}
