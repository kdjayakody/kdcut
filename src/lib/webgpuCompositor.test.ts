import { describe, expect, it } from 'vitest'
import { chooseCompositorBackend, detectWebGpu, exportAfterDeviceLoss, WebGpuCompositor } from './webgpuCompositor'

describe('WebGPU compositor', () => {
  it('falls back to Canvas 2D when WebGPU is missing', () => {
    if (!detectWebGpu()) {
      expect(chooseCompositorBackend()).toBe('canvas2d')
    } else {
      expect(['webgpu', 'canvas2d']).toContain(chooseCompositorBackend())
    }
  })

  it('fails an export clearly when the GPU cannot be recreated', () => {
    expect(exportAfterDeviceLoss(false)).toBe('fail')
    expect(exportAfterDeviceLoss(true)).toBe('continue')
  })

  it('switches to the fallback after repeated device loss', async () => {
    const compositor = new WebGpuCompositor()
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : ({ getContext: () => null } as unknown as OffscreenCanvas)
    await compositor.handleDeviceLost(canvas, 'destroyed')
    await compositor.handleDeviceLost(canvas, 'destroyed')
    await compositor.handleDeviceLost(canvas, 'destroyed')
    await compositor.handleDeviceLost(canvas, 'destroyed')
    expect(compositor.usingFallback).toBe(true)
  })
})
