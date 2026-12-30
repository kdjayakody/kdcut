import { describe, expect, it } from 'vitest'
import { buildStoreZip } from './zipStore'

describe('store zip', () => {
  it('writes a zip signature and the entry name', async () => {
    const blob = buildStoreZip([{ name: 'frame-0001.png', data: new Uint8Array([1, 2, 3]) }])
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(new TextDecoder().decode(bytes)).toContain('frame-0001.png')
  })
})
