import { describe, expect, it } from 'vitest'
import { validateSnapshot } from './projectPackage'

describe('project package validation', () => {
  it('rejects a damaged snapshot', () => {
    expect(() => validateSnapshot({ version: 2 })).toThrow(/damaged/)
  })
})
