import { beforeEach, describe, expect, it, vi } from 'vitest'

const registerSW = vi.fn()

vi.mock('virtual:pwa-register', () => ({
  registerSW: (...args: unknown[]) => registerSW(...args),
}))

describe('app update prompt', () => {
  beforeEach(async () => {
    registerSW.mockReset()
    registerSW.mockReturnValue(vi.fn().mockResolvedValue(undefined))
    const { resetAppUpdateForTests } = await import('./pwaUpdate')
    resetAppUpdateForTests()
  })

  it('shows an update only after the service worker reports a refresh', async () => {
    const pwa = await import('./pwaUpdate')
    pwa.startServiceWorker()
    expect(pwa.isAppUpdateReady()).toBe(false)
    const options = registerSW.mock.calls[0][0] as { onNeedRefresh: () => void }
    options.onNeedRefresh()
    expect(pwa.isAppUpdateReady()).toBe(true)
  })

  it('reloads through the registered updater and can be dismissed', async () => {
    const update = vi.fn().mockResolvedValue(undefined)
    registerSW.mockReturnValue(update)
    const pwa = await import('./pwaUpdate')
    pwa.startServiceWorker()
    const options = registerSW.mock.calls[0][0] as { onNeedRefresh: () => void }
    options.onNeedRefresh()
    pwa.dismissAppUpdate()
    expect(pwa.isAppUpdateReady()).toBe(false)

    options.onNeedRefresh()
    await pwa.applyAppUpdate()
    expect(update).toHaveBeenCalledWith(true)
    expect(pwa.isAppUpdateReady()).toBe(false)
  })
})
