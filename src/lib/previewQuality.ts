export const PREVIEW_QUALITIES = ['full', 'half', 'quarter', 'auto'] as const
export type PreviewQuality = (typeof PREVIEW_QUALITIES)[number]

export const PREVIEW_QUALITY_KEY = 'kdcut.preview.quality.v1'
const memory = new Map<string, string>()

function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}

function writeStore(key: string, value: string): void {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    // Keep the in-memory value when storage is unavailable.
  }
}

export function previewScaleFor(quality: PreviewQuality, autoScale = 1): number {
  if (quality === 'half') return 0.5
  if (quality === 'quarter') return 0.25
  if (quality === 'auto') return autoScale
  return 1
}

export function previewCanvasSize(
  width: number,
  height: number,
  scale: number,
): { width: number; height: number } {
  const safe = Math.min(1, Math.max(0.25, scale))
  return {
    width: Math.max(2, Math.round(width * safe / 2) * 2),
    height: Math.max(2, Math.round(height * safe / 2) * 2),
  }
}

/** Lower Auto quality when a frame misses the budget; raise it again when playback is smooth. */
export function nextAutoScale(current: number, frameMs: number, budgetMs: number): number {
  if (frameMs > budgetMs * 1.15) {
    if (current > 0.5) return 0.5
    if (current > 0.25) return 0.25
    return 0.25
  }
  if (frameMs < budgetMs * 0.7) {
    if (current < 0.5) return 0.5
    if (current < 1) return 1
  }
  return current
}

export function loadPreviewQuality(): PreviewQuality {
  try {
    const raw = readStore(PREVIEW_QUALITY_KEY)
    return PREVIEW_QUALITIES.includes(raw as PreviewQuality) ? raw as PreviewQuality : 'full'
  } catch {
    return 'full'
  }
}

export function savePreviewQuality(quality: PreviewQuality): void {
  writeStore(PREVIEW_QUALITY_KEY, quality)
}
