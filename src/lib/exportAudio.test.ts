import { describe, expect, it, vi } from 'vitest'
import { resumeAudioContext } from './exportTimeline'

describe('resumeAudioContext', () => {
  it('returns immediately when the context is already running', async () => {
    const resume = vi.fn()
    await expect(resumeAudioContext({ state: 'running', resume })).resolves.toBe(true)
    expect(resume).not.toHaveBeenCalled()
  })

  it('does not wait forever when resume never settles', async () => {
    const started = Date.now()
    const resume = vi.fn(() => new Promise<void>(() => undefined))
    await expect(
      resumeAudioContext({ state: 'suspended', resume }, 40),
    ).resolves.toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(resume).toHaveBeenCalledOnce()
  })

  it('reports success when resume starts the context', async () => {
    const audioCtx = {
      state: 'suspended' as AudioContextState,
      resume: vi.fn(async () => {
        audioCtx.state = 'running'
      }),
    }
    await expect(resumeAudioContext(audioCtx, 200)).resolves.toBe(true)
  })
})
