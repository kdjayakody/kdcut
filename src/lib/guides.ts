export interface GuideSettings {
  center: boolean
  thirds: boolean
  titleSafe: boolean
  platformSafe: boolean
}

export const DEFAULT_GUIDES: GuideSettings = {
  center: false,
  thirds: false,
  titleSafe: false,
  platformSafe: false,
}

const STORAGE_KEY = 'kdcut.previewGuides'

export function loadGuideSettings(): GuideSettings {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_GUIDES
    const saved = JSON.parse(raw) as Partial<GuideSettings>
    return {
      center: saved.center === true,
      thirds: saved.thirds === true,
      titleSafe: saved.titleSafe === true,
      platformSafe: saved.platformSafe === true,
    }
  } catch {
    return DEFAULT_GUIDES
  }
}

export function saveGuideSettings(settings: GuideSettings): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Guides still work for this session.
  }
}

export function snapNormalized(value: number, targets: number[], threshold = 0.02): { value: number; snapped: number | null } {
  let best: number | null = null
  let distance = threshold
  for (const target of targets) {
    const delta = Math.abs(value - target)
    if (delta <= distance) {
      best = target
      distance = delta
    }
  }
  return { value: best ?? value, snapped: best }
}

export function guideSnapTargets(settings: GuideSettings): { x: number[]; y: number[] } {
  const x = [0, 1]
  const y = [0, 1]
  if (settings.center || settings.thirds) {
    x.push(0.5)
    y.push(0.5)
  }
  if (settings.thirds) {
    x.push(1 / 3, 2 / 3)
    y.push(1 / 3, 2 / 3)
  }
  if (settings.titleSafe) {
    x.push(0.1, 0.9)
    y.push(0.1, 0.9)
  }
  return { x, y }
}
