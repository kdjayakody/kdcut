import { describe, expect, it } from 'vitest'
import { DEFAULT_GUIDES, guideSnapTargets, snapNormalized } from './guides'

describe('preview guides', () => {
  it('snaps a nearby value to the centre', () => {
    expect(snapNormalized(0.51, [0.5]).value).toBe(0.5)
    expect(snapNormalized(0.6, [0.5]).snapped).toBeNull()
  })

  it('includes centre and thirds when those guides are on', () => {
    const targets = guideSnapTargets({ ...DEFAULT_GUIDES, center: true, thirds: true })
    expect(targets.x).toContain(0.5)
    expect(targets.x).toContain(1 / 3)
  })
})
