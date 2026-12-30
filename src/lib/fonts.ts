export interface BundledFont {
  id: string
  label: string
  family: string
  regular: string
  bold: string
  scripts: Array<'latin' | 'sinhala' | 'tamil'>
}

export const BUNDLED_FONTS: BundledFont[] = [
  {
    id: 'noto-sans',
    label: 'Noto Sans',
    family: 'KDCut Sans',
    regular: 'fonts/NotoSans-Regular.ttf',
    bold: 'fonts/NotoSans-Bold.ttf',
    scripts: ['latin'],
  },
  {
    id: 'noto-sinhala',
    label: 'Noto Sans Sinhala',
    family: 'KDCut Sans Sinhala',
    regular: 'fonts/NotoSansSinhala-Regular.ttf',
    bold: 'fonts/NotoSansSinhala-Bold.ttf',
    scripts: ['sinhala', 'latin'],
  },
  {
    id: 'noto-tamil',
    label: 'Noto Sans Tamil',
    family: 'KDCut Sans Tamil',
    regular: 'fonts/NotoSansTamil-Regular.ttf',
    bold: 'fonts/NotoSansTamil-Bold.ttf',
    scripts: ['tamil', 'latin'],
  },
]

export type ScriptKind = 'latin' | 'sinhala' | 'tamil' | 'other'

export function scriptOf(char: string): ScriptKind {
  const code = char.codePointAt(0) ?? 0
  if (code === 0x200c || code === 0x200d) return 'other'
  if (code >= 0x0d80 && code <= 0x0dff) return 'sinhala'
  if (code >= 0x0b80 && code <= 0x0bff) return 'tamil'
  if (code <= 0x024f || (code >= 0x1e00 && code <= 0x1eff)) return 'latin'
  if (/\s/u.test(char) || /[\p{P}\p{S}\p{M}]/u.test(char)) return 'latin'
  return 'other'
}

export function splitScriptRuns(text: string): Array<{ text: string; script: ScriptKind }> {
  const runs: Array<{ text: string; script: ScriptKind }> = []
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const joiner = code === 0x200c || code === 0x200d
    const script = joiner ? (runs[runs.length - 1]?.script ?? 'other') : scriptOf(char)
    const last = runs[runs.length - 1]
    if (last && (last.script === script || script === 'latin' && last.script !== 'other' && /[\s\p{P}\p{S}]/u.test(char))) {
      last.text += char
    } else if (last && last.script === 'latin' && script !== 'other' && /[\s\p{P}\p{S}]/u.test(last.text.slice(-1))) {
      last.text += char
      last.script = script
    } else {
      runs.push({ text: char, script })
    }
  }
  return runs
}

export function fontForScript(script: ScriptKind, preferred?: string): BundledFont {
  const preferredFont = BUNDLED_FONTS.find((font) => font.family === preferred || font.id === preferred)
  if (preferredFont && (script === 'latin' || script === 'other' || preferredFont.scripts.includes(script as 'sinhala' | 'tamil'))) {
    if (script === 'sinhala' && !preferredFont.scripts.includes('sinhala')) {
      return BUNDLED_FONTS[1]
    }
    if (script === 'tamil' && !preferredFont.scripts.includes('tamil')) {
      return BUNDLED_FONTS[2]
    }
    return preferredFont
  }
  if (script === 'sinhala') return BUNDLED_FONTS[1]
  if (script === 'tamil') return BUNDLED_FONTS[2]
  return BUNDLED_FONTS[0]
}

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.endsWith('/') ? base : `${base}/`}${path}`
}

const fontBytes = new Map<string, ArrayBuffer>()
const localFonts: Array<{ family: string; bytes: ArrayBuffer }> = []
let loadPromise: Promise<void> | null = null
let fontsReady = false

export function bundledFontsReady(): boolean {
  return fontsReady
}

export function getFontBytes(family: string, bold: boolean): ArrayBuffer | undefined {
  const local = localFonts.find((font) => font.family === family)
  if (local) return local.bytes
  return fontBytes.get(`${family}:${bold ? 'bold' : 'regular'}`)
}

async function registerFace(family: string, bytes: ArrayBuffer, weight: string): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return
  const face = new FontFace(family, bytes, { weight })
  await face.load()
  document.fonts.add(face)
}

export async function loadBundledFonts(): Promise<void> {
  if (fontsReady) return
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    for (const font of BUNDLED_FONTS) {
      const regular = await fetch(assetUrl(font.regular)).then((response) => {
        if (!response.ok) throw new Error(`Could not load ${font.regular}`)
        return response.arrayBuffer()
      })
      const bold = await fetch(assetUrl(font.bold)).then((response) => {
        if (!response.ok) throw new Error(`Could not load ${font.bold}`)
        return response.arrayBuffer()
      })
      fontBytes.set(`${font.family}:regular`, regular)
      fontBytes.set(`${font.family}:bold`, bold)
      await registerFace(font.family, regular, '400')
      await registerFace(font.family, bold, '700')
    }
    fontsReady = true
  })()
  try {
    await loadPromise
  } catch (error) {
    loadPromise = null
    throw error
  }
}

export async function loadLocalFonts(): Promise<Array<{ family: string }>> {
  const query = (globalThis as { queryLocalFonts?: () => Promise<Array<{ family: string; fullName: string; blob: () => Promise<Blob> }>> }).queryLocalFonts
  if (!query) return []
  const fonts = await query()
  const seen = new Set<string>()
  const list: Array<{ family: string }> = []
  for (const font of fonts) {
    if (seen.has(font.family)) continue
    seen.add(font.family)
    try {
      const blob = await font.blob()
      const bytes = await blob.arrayBuffer()
      localFonts.push({ family: font.family, bytes })
      await registerFace(font.family, bytes, '400')
      list.push({ family: font.family })
    } catch {
      // Skip fonts the browser will not expose as raw bytes.
    }
  }
  return list
}
