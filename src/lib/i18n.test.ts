import { describe, expect, it } from 'vitest'
import { MESSAGE_KEYS, t } from './i18n'

describe('i18n', () => {
  it('has English and Sinhala text for every key', () => {
    for (const key of MESSAGE_KEYS) {
      expect(t('en', key).length).toBeGreaterThan(0)
      expect(t('si', key).length).toBeGreaterThan(0)
    }
    expect(t('si', 'export')).not.toBe(t('en', 'export'))
  })
})
