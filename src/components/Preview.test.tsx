import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Preview } from './Preview'
import { useProjectStore } from '../store/projectStore'

vi.mock('../store/projectStore', async () => {
  const actual = await vi.importActual<typeof import('../store/projectStore')>(
    '../store/projectStore',
  )
  const useProjectStoreMock = ((
    selector: (state: ReturnType<typeof actual.useProjectStore.getState>) => unknown,
  ) => selector(actual.useProjectStore.getState())) as typeof actual.useProjectStore
  Object.assign(useProjectStoreMock, actual.useProjectStore)
  return { ...actual, useProjectStore: useProjectStoreMock }
})

describe('Preview transport accessibility', () => {
  beforeEach(() => {
    useProjectStore.setState({
      clips: [
        {
          id: 'clip-1',
          trackId: 'video-1',
          assetId: 'asset-1',
          kind: 'video',
          name: 'Clip 1',
          start: 0,
          duration: 10,
          trimIn: 0,
          trimOut: 10,
          volume: 1,
          opacity: 1,
        },
      ],
      playhead: 0,
      playing: false,
      volume: 1,
      muted: false,
    })
  })

  it('announces formatted timecode on the scrub bar as playhead updates', () => {
    useProjectStore.setState({ playhead: 3.5 })
    const htmlAt35 = renderToStaticMarkup(<Preview />)
    expect(htmlAt35).toContain('aria-label="Scrub playhead"')
    expect(htmlAt35).toContain('aria-valuetext="00:00:03:15"')

    useProjectStore.setState({ playhead: 7.25, playing: true })
    const htmlAt725 = renderToStaticMarkup(<Preview />)
    expect(htmlAt725).toContain('aria-valuetext="00:00:07:08"')
  })

  it('shows the preview speed menu with the chosen rate', () => {
    useProjectStore.setState({ previewRate: 0.5, playing: false, playbackRate: 1 })
    const html = renderToStaticMarkup(<Preview />)
    expect(html).toContain('data-testid="preview-rate"')
    expect(html).toContain('value="0.5"')
    expect(html).toContain('0.5×')
  })

  it('exposes the loop toggle as a pressed button', () => {
    useProjectStore.setState({ loopPlayback: false })
    expect(renderToStaticMarkup(<Preview />)).toContain('aria-pressed="false"')
    useProjectStore.setState({ loopPlayback: true })
    const html = renderToStaticMarkup(<Preview />)
    expect(html).toContain('data-testid="loop-toggle"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-label="Disable loop playback"')
  })

  it('announces volume as a percentage or Muted on the volume slider', () => {
    useProjectStore.setState({ volume: 0.75, muted: false })
    const htmlUnmuted = renderToStaticMarkup(<Preview />)
    expect(htmlUnmuted).toContain('aria-label="Volume"')
    expect(htmlUnmuted).toContain('aria-valuetext="75%"')

    useProjectStore.setState({ volume: 0.75, muted: true })
    const htmlMuted = renderToStaticMarkup(<Preview />)
    expect(htmlMuted).toContain('aria-valuetext="Muted"')
  })
})
