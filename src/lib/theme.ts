export const THEME_STORAGE_KEY = 'kdcut.theme'

export type ThemeChoice = 'system' | 'dark' | 'light' | 'contrast'
export type ResolvedTheme = 'dark' | 'light' | 'contrast'

export const THEME_CHOICES: ThemeChoice[] = ['system', 'dark', 'light', 'contrast']

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || value === 'dark' || value === 'light' || value === 'contrast'
}

export function loadThemeChoice(): ThemeChoice {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_STORAGE_KEY)
    return isThemeChoice(raw) ? raw : 'system'
  } catch {
    return 'system'
  }
}

export function saveThemeChoice(choice: ThemeChoice): void {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, choice)
  } catch {
    // Private mode can block storage; the current session still applies the theme.
  }
}

export function resolveTheme(
  choice: ThemeChoice,
  media: { prefersLight: boolean; prefersContrast: boolean },
): ResolvedTheme {
  if (choice === 'light' || choice === 'dark' || choice === 'contrast') return choice
  if (media.prefersContrast) return 'contrast'
  if (media.prefersLight) return 'light'
  return 'dark'
}

export function readSystemThemeMedia(): { prefersLight: boolean; prefersContrast: boolean } {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { prefersLight: false, prefersContrast: false }
  }
  return {
    prefersLight: window.matchMedia('(prefers-color-scheme: light)').matches,
    prefersContrast: window.matchMedia('(prefers-contrast: more)').matches,
  }
}

export function applyResolvedTheme(theme: ResolvedTheme): void {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.style.colorScheme = theme === 'light' ? 'light' : 'dark'
}

export function applyThemeChoice(choice: ThemeChoice = loadThemeChoice()): ResolvedTheme {
  const theme = resolveTheme(choice, readSystemThemeMedia())
  applyResolvedTheme(theme)
  return theme
}

export function startThemeSync(): () => void {
  applyThemeChoice()
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined
  }
  const light = window.matchMedia('(prefers-color-scheme: light)')
  const contrast = window.matchMedia('(prefers-contrast: more)')
  const onChange = () => {
    if (loadThemeChoice() === 'system') applyThemeChoice('system')
  }
  light.addEventListener('change', onChange)
  contrast.addEventListener('change', onChange)
  return () => {
    light.removeEventListener('change', onChange)
    contrast.removeEventListener('change', onChange)
  }
}
