import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { contrastRatio, meetsWcagAa } from './contrast'
import {
  applyThemeChoice,
  loadThemeChoice,
  resolveTheme,
  saveThemeChoice,
  THEME_STORAGE_KEY,
} from './theme'

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.css'), 'utf8')

function themeBlock(theme: 'dark' | 'light' | 'contrast'): Record<string, string> {
  const pattern =
    theme === 'dark'
      ? /:root,\s*:root\[data-theme="dark"\]\s*\{([^}]+)\}/
      : new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`)
  const match = css.match(pattern)
  if (!match) throw new Error(`Missing ${theme} theme block`)
  const vars: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const pair = line.match(/--([a-z0-9-]+):\s*([^;]+);/)
    if (pair) vars[pair[1]] = pair[2].trim()
  }
  return vars
}

describe('theme choice', () => {
  it('follows colour scheme and contrast when the choice is system', () => {
    expect(resolveTheme('system', { prefersLight: false, prefersContrast: false })).toBe('dark')
    expect(resolveTheme('system', { prefersLight: true, prefersContrast: false })).toBe('light')
    expect(resolveTheme('system', { prefersLight: true, prefersContrast: true })).toBe('contrast')
    expect(resolveTheme('light', { prefersLight: false, prefersContrast: true })).toBe('light')
  })

  it('remembers a manual choice in local storage', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    })
    saveThemeChoice('contrast')
    expect(store.get(THEME_STORAGE_KEY)).toBe('contrast')
    expect(loadThemeChoice()).toBe('contrast')
    vi.unstubAllGlobals()
  })

  it('writes the resolved theme onto the document', () => {
    const attrs = new Map<string, string>()
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          attrs.set(name, value)
        },
        style: { colorScheme: '' },
      },
    })
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    })
    expect(applyThemeChoice('light')).toBe('light')
    expect(attrs.get('data-theme')).toBe('light')
    vi.unstubAllGlobals()
  })
})

describe('theme contrast', () => {
  for (const theme of ['dark', 'light', 'contrast'] as const) {
    it(`${theme} text and controls meet WCAG AA`, () => {
      const vars = themeBlock(theme)
      expect(meetsWcagAa(vars.text, vars.bg)).toBe(true)
      expect(meetsWcagAa(vars.text, vars.panel)).toBe(true)
      expect(meetsWcagAa(vars.muted, vars.panel)).toBe(true)
      expect(meetsWcagAa(vars.muted, vars.bg)).toBe(true)
      expect(meetsWcagAa(vars['on-accent'], vars.accent)).toBe(true)
      expect(contrastRatio(vars.focus, vars.bg)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(vars['line-strong'], vars.panel)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(vars.thumb, vars.panel)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(vars.danger, vars.panel)).toBeGreaterThanOrEqual(3)
    })
  }
})
