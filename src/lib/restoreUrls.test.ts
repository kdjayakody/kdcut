import { afterEach, expect, it, vi } from 'vitest'
import { loadMediaBlob } from './mediaStore'
import { rehydrateAssets } from './persist'

vi.mock('./mediaStore', () => ({ loadMediaBlob: vi.fn() }))
afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(loadMediaBlob).mockReset()
})

const assets = ['a', 'b', 'c'].map(id => ({
  id, name: id, kind: 'image' as const, mimeType: 'image/png', size: 1, duration: 2,
}))
const record = { ...assets[0], blob: new Blob() }

it('allocates no URLs if a read fails', async () => {
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:a')
  vi.mocked(loadMediaBlob).mockResolvedValueOnce(record).mockRejectedValue(new Error('read'))
  await expect(rehydrateAssets(assets)).rejects.toThrow('read')
  expect(create).not.toHaveBeenCalled()
})

it('revokes earlier URLs on creation failure', async () => {
  vi.mocked(loadMediaBlob).mockResolvedValue(record)
  const error = new Error('create')
  vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:a')
    .mockImplementation(() => { throw error })
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  await expect(rehydrateAssets(assets)).rejects.toBe(error)
  expect(revoke).toHaveBeenCalledWith('blob:a')
})

it('keeps successful URLs in order across a missing asset', async () => {
  vi.mocked(loadMediaBlob).mockResolvedValueOnce(record).mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(record)
  vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:a').mockReturnValueOnce('blob:c')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  expect(await rehydrateAssets(assets)).toEqual([
    { ...assets[0], objectUrl: 'blob:a', offline: false },
    { ...assets[1], objectUrl: '', offline: true },
    { ...assets[2], objectUrl: 'blob:c', offline: false },
  ])
  expect(revoke).not.toHaveBeenCalled()
})
