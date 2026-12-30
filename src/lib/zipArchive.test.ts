import { describe, expect, it } from 'vitest'
import { buildStoreZipFromBlobs, readZipEntries } from './zipArchive'

describe('zip archive', () => {
  it('roundtrips stored entries', async () => {
    const zip = await buildStoreZipFromBlobs([
      { name: 'project.json', blob: new Blob(['{"ok":true}']) },
      { name: 'media/a/clip.txt', blob: new Blob(['hello']) },
    ])
    const entries = await readZipEntries(zip)
    expect(entries.map((entry) => entry.name)).toEqual(['project.json', 'media/a/clip.txt'])
    expect(await entries[1].blob.text()).toBe('hello')
  })

  it('rejects a non-zip file', async () => {
    await expect(readZipEntries(new Blob(['nope']))).rejects.toThrow(/ZIP/)
  })
})
