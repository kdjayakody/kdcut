// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRACKS, useProjectStore } from '../store/projectStore'
import type { MediaAsset, TimelineClip } from '../types'
import { Inspector } from './Inspector'

function makeAsset(id: string): MediaAsset {
  return {
    id,
    name: `${id}.png`,
    kind: 'image',
    mimeType: 'image/png',
    duration: 5,
    width: 800,
    height: 600,
    objectUrl: `blob:${id}`,
    size: 2048,
  }
}

function makeClip(asset: MediaAsset, start: number): TimelineClip {
  return {
    id: `clip-${asset.id}`,
    trackId: 'track_video',
    assetId: asset.id,
    kind: 'image',
    name: asset.name,
    start,
    duration: 5,
    trimIn: 0,
    trimOut: 5,
    volume: 1,
    opacity: 1,
  }
}

describe('Inspector media copy feedback', () => {
  const first = makeAsset('first')
  const second = makeAsset('second')
  const firstClip = makeClip(first, 0)
  const secondClip = makeClip(second, 5)
  let host: HTMLDivElement
  let root: Root
  let writeText: ReturnType<typeof vi.fn<(value: string) => Promise<void>>>

  function copyButton() {
    return host.querySelector<HTMLButtonElement>('[data-testid="copy-media-info"]')!
  }

  function select(clip: TimelineClip) {
    act(() => useProjectStore.setState({ selectedClipId: clip.id, selectedClipIds: [clip.id] }))
  }

  async function copy() {
    await act(async () => copyButton().click())
  }

  function advance(ms: number) {
    act(() => vi.advanceTimersByTime(ms))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    useProjectStore.setState({
      projectName: 'Test',
      assets: [first, second],
      tracks: DEFAULT_TRACKS,
      clips: [firstClip, secondClip],
      selectedClipId: firstClip.id,
      selectedClipIds: [firstClip.id],
      selectedMarkerId: null,
      markers: [],
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(<Inspector />))
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('starts with idle feedback on a different asset and resets the new copy on its own timer', async () => {
    await copy()
    expect(copyButton().textContent).toBe('Copied')
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('first.png'))
    advance(1000)

    select(secondClip)
    expect(copyButton().textContent).toBe('Copy details')
    await copy()
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('second.png'))
    advance(1000)
    expect(copyButton().textContent).toBe('Copied')
    advance(1000)
    expect(copyButton().textContent).toBe('Copy details')
  })

  it('ignores a delayed clipboard completion from the previous asset', async () => {
    let finish!: () => void
    writeText.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    await copy()
    select(secondClip)
    await act(async () => finish())
    expect(copyButton().textContent).toBe('Copy details')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('restarts the two-second timeout on a second copy of the same asset', async () => {
    await copy()
    advance(1000)
    await copy()
    advance(1000)
    expect(copyButton().textContent).toBe('Copied')
    advance(1000)
    expect(copyButton().textContent).toBe('Copy details')
  })
})
