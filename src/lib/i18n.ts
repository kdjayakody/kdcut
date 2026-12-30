export type Locale = 'en' | 'si'

const STORAGE_KEY = 'kdcut.locale'

const en = {
  media: 'Media',
  importFiles: 'Import files',
  importFolder: 'Import folder',
  loadSample: 'Load sample project',
  searchMedia: 'Search media',
  unusedMedia: 'Unused',
  usedMedia: 'Used',
  removeUnused: 'Remove unused media',
  export: 'Export',
  play: 'Play',
  pause: 'Pause',
  properties: 'Properties',
  language: 'Language',
  english: 'English',
  sinhala: 'Sinhala',
  about: 'System check',
  guides: 'Guides',
  cancelExport: 'Cancel export',
  customSize: 'Custom…',
} as const

const si: Record<keyof typeof en, string> = {
  media: 'මාධ්‍ය',
  importFiles: 'ගොනු ආයාත කරන්න',
  importFolder: 'ෆෝල්ඩරය ආයාත කරන්න',
  loadSample: 'නියැදි ව්‍යාපෘතිය පූරණය කරන්න',
  searchMedia: 'මාධ්‍ය සොයන්න',
  unusedMedia: 'භාවිත නොකළ',
  usedMedia: 'භාවිත කළ',
  removeUnused: 'භාවිත නොකළ මාධ්‍ය ඉවත් කරන්න',
  export: 'නිර්යාත කරන්න',
  play: 'ධාවනය',
  pause: 'විරාමය',
  properties: 'ගුණාංග',
  language: 'භාෂාව',
  english: 'ඉංග්‍රීසි',
  sinhala: 'සිංහල',
  about: 'පද්ධති පරීක්ෂාව',
  guides: 'මාර්ගෝපදේශ',
  cancelExport: 'නිර්යාතය අවලංගු කරන්න',
  customSize: 'අභිරුචි…',
}

export type MessageKey = keyof typeof en

const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, si }

export function isLocale(value: string): value is Locale {
  return value === 'en' || value === 'si'
}

export function loadLocale(): Locale {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    return raw && isLocale(raw) ? raw : 'en'
  } catch {
    return 'en'
  }
}

export function saveLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, locale)
  } catch {
    // The session still uses the chosen language.
  }
}

export function t(locale: Locale, key: MessageKey): string {
  return dictionaries[locale][key] ?? dictionaries.en[key]
}

export const MESSAGE_KEYS = Object.keys(en) as MessageKey[]
