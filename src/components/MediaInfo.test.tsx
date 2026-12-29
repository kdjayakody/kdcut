import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MediaInfo } from './MediaInfo'
import type { MediaAsset } from '../types'

const video: MediaAsset = {
  id: 'asset-video',
  name: 'clip.mp4',
  kind: 'video',
  mimeType: 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"',
  duration: 12.5,
  width: 1920,
  height: 1080,
  objectUrl: 'blob:http://localhost/should-never-be-copied',
  size: 12_400_000,
}

const image: MediaAsset = {
  id: 'asset-image',
  name: 'still.png',
  kind: 'image',
  mimeType: 'image/png',
  duration: 0,
  width: 800,
  height: 600,
  objectUrl: 'blob:http://localhost/still',
  size: 2048,
}

const bare: MediaAsset = {
  id: 'asset-bare',
  name: 'voice.webm',
  kind: 'audio',
  mimeType: '',
  duration: Number.NaN,
  objectUrl: 'blob:http://localhost/voice',
  size: 0,
}

describe('MediaInfo', () => {
  it('shows the reported fields for a video', () => {
    const html = renderToStaticMarkup(<MediaInfo asset={video} />)

    expect(html).toContain('Media info')
    expect(html).toContain('clip.mp4')
    expect(html).toContain('1920×1080')
    expect(html).toContain('11.8 MB')
    expect(html).toContain('0:12.5')
    expect(html).toContain('avc1.42E01E')
    expect(html).toContain('mp4a.40.2')
    expect(html).toContain('Copy details')
    expect(html).not.toContain('blob:')
  })

  it('keeps the resolution for an image and leaves the duration out', () => {
    const html = renderToStaticMarkup(<MediaInfo asset={image} />)

    expect(html).toContain('800×600')
    expect(html).toContain('2.0 KB')
    expect(html).not.toContain('Duration')
  })

  it('says Unknown instead of guessing when the browser reported nothing', () => {
    const html = renderToStaticMarkup(<MediaInfo asset={bare} />)

    expect(html).toContain('Unknown')
    expect(html).not.toContain('0 B')
    expect(html).toContain('Sample rate')
    expect(html).toContain('Channels')
  })

  it('renders the copy button with an accessible name', () => {
    const html = renderToStaticMarkup(<MediaInfo asset={video} />)

    expect(html).toContain('data-testid="copy-media-info"')
    expect(html).toContain('aria-live="polite"')
  })
})

describe('MediaInfo copy status', () => {
  it('reports a failed copy without throwing', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const { copyMediaInfo } = await import('../lib/mediaInfo')
    const status = await copyMediaInfo(video)

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('clip.mp4'))
    expect(status).toBe('failed')
    vi.unstubAllGlobals()
  })

  it('reports a successful copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const { copyMediaInfo } = await import('../lib/mediaInfo')
    const status = await copyMediaInfo(video)

    expect(status).toBe('copied')
    const copied = writeText.mock.calls[0][0] as string
    expect(copied).toContain('File name: clip.mp4')
    expect(copied).not.toContain('blob:')
    vi.unstubAllGlobals()
  })
})
