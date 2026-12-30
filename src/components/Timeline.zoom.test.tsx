// @vitest-environment happy-dom

import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRACKS, useProjectStore } from '../store/projectStore'
import type { TimelineClip } from '../types'
import { Timeline, type TimelineHandle } from './Timeline'

describe('timeline fit on viewport resize', () => {
  let host: HTMLDivElement
  let root: Root
  const ref = createRef<TimelineHandle>()
  let width = 1200
  const clip: TimelineClip = {
    id: 'clip', trackId: 'track_video', assetId: 'video', kind: 'video',
    name: 'Video', start: 0, duration: 10, trimIn: 0, trimOut: 10, volume: 1, opacity: 1,
  }

  const zoom = () => useProjectStore.getState().pxPerSecond
  function resize(next: number) {
    width = next
    vi.stubGlobal('innerWidth', width)
    act(() => window.dispatchEvent(new Event('resize')))
  }

  beforeEach(() => {
    width = 1200
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('innerHeight', 800)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
    useProjectStore.setState({
      clips: [clip], tracks: DEFAULT_TRACKS, markers: [], selectedClipIds: [],
      selectedClipId: null, selectedMarkerId: null, playhead: 0, pxPerSecond: 80,
      zoomMode: 'initial', timelineScrollLeft: 0,
      past: [], future: [],
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(<Timeline ref={ref} onShowShortcuts={() => {}} />))
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('restores a fitted view after widening a phone layout', () => {
    resize(390)
    expect(zoom()).toBeCloseTo(26.6)
    resize(1200)
    expect(zoom()).toBeCloseTo(97.2)
    resize(1000)
    expect(zoom()).toBeCloseTo(77.2)
  })

  it('preserves manual desktop zoom when resizing to phone and back', () => {
    act(() => host.querySelector<HTMLButtonElement>('[data-testid=zoom-in]')!.click())
    expect(zoom()).toBe(100)
    resize(390)
    expect(zoom()).toBe(100)
    resize(1200)
    expect(zoom()).toBe(100)
  })

  it('preserves keyboard and wheel zoom after an automatic fit', () => {
    resize(390)
    act(() => ref.current!.zoomAtPlayhead(1))
    const manual = zoom()
    resize(1200)
    expect(zoom()).toBe(manual)
    resize(390)
    expect(zoom()).toBe(manual)
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true })
    Object.defineProperty(wheel, 'ctrlKey', { value: true })
    act(() => host.querySelector<HTMLElement>('.timeline')!.dispatchEvent(wheel))
    const wheeled = zoom()
    expect(wheeled).toBeGreaterThan(manual)
    resize(1200)
    expect(zoom()).toBe(wheeled)
  })

  it('returns to adaptive fit when Fit is selected explicitly', () => {
    act(() => host.querySelector<HTMLButtonElement>('[data-testid=zoom-in]')!.click())
    act(() => host.querySelector<HTMLButtonElement>('[data-testid=zoom-fit]')!.click())
    expect(zoom()).toBeCloseTo(97.2)
    resize(390)
    expect(zoom()).toBeCloseTo(26.6)
    resize(1200)
    expect(zoom()).toBeCloseTo(97.2)
  })
})
