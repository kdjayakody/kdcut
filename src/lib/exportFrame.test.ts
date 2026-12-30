import { afterEach, describe, expect, it, vi } from 'vitest'
import { MediaRuntime } from '../engine/runtime'
import type { MediaAsset, TimelineClip } from '../types'
import { buildFrameFilename, exportCurrentFrame } from './exportTimeline'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('buildFrameFilename', () => {
  it('names the file with project name, timecode, and extension', () => {
    expect(buildFrameFilename('My Summer Edit', 65.5, 'png')).toBe(
      'My-Summer-Edit-00-01-05-15.png',
    )
    expect(buildFrameFilename('My Summer Edit', 65.5, 'jpeg')).toBe(
      'My-Summer-Edit-00-01-05-15.jpg',
    )
  })

  it('sanitizes illegal filename characters and clamps negative timecodes', () => {
    expect(buildFrameFilename('Draft: v1/2*?"<>|', -3, 'png')).toBe(
      'Draft-v1-2-00-00-00-00.png',
    )
  })

  it('falls back to kdcut-project when name is empty or punctuation-only', () => {
    expect(buildFrameFilename('   ///...   ', 0, 'jpeg')).toBe(
      'kdcut-project-00-00-00-00.jpg',
    )
  })

  it('preserves non-ASCII characters and strips control characters', () => {
    expect(buildFrameFilename('旅行\t動画\u0007\u007f', 2, 'png')).toBe(
      '旅行-動画-00-00-02-00.png',
    )
  })

  it('guards against non-finite playhead values', () => {
    expect(buildFrameFilename('Demo', Number.NaN, 'png')).toBe('Demo-00-00-00-00.png')
    expect(buildFrameFilename('Demo', Number.POSITIVE_INFINITY, 'jpeg')).toBe(
      'Demo-00-00-00-00.jpg',
    )
  })
})

describe('exportCurrentFrame', () => {
  it('renders at full project resolution and encodes PNG/JPEG with canvas.toBlob', async () => {
    const calls: Array<{ type?: string; quality?: number }> = []
    const fakeCtx = {} as CanvasRenderingContext2D
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
      toBlob: vi.fn((callback: BlobCallback, type?: string, quality?: number) => {
        calls.push({ type, quality })
        callback(new Blob(['img'], { type }))
      }),
    }
    vi.stubGlobal('document', {
      createElement: vi.fn(() => fakeCanvas),
    })

    const runtime = {
      sync: vi.fn(),
      waitForFrame: vi.fn(async () => undefined),
      draw: vi.fn(),
    }

    const png = await exportCurrentFrame({
      projectName: 'Demo Project',
      clips: [],
      assets: [],
      playhead: 12.5,
      width: 1920,
      height: 1080,
      volume: 1,
      muted: false,
      format: 'png',
      runtime,
    })

    expect(fakeCanvas.width).toBe(1920)
    expect(fakeCanvas.height).toBe(1080)
    expect(runtime.sync).toHaveBeenCalledWith([], [], 12.5, false, 1, false, 1, [])
    expect(runtime.waitForFrame).toHaveBeenCalledWith([], [], 12.5)
    expect(runtime.draw).toHaveBeenCalledWith(fakeCtx, [], [], 12.5, 1920, 1080, [])
    expect(png.filename).toBe('Demo-Project-00-00-12-15.png')
    expect(png.blob.type).toBe('image/png')
    expect(calls[0]).toEqual({ type: 'image/png', quality: undefined })

    const jpeg = await exportCurrentFrame({
      projectName: 'Demo Project',
      clips: [],
      assets: [],
      playhead: 12.5,
      width: 1080,
      height: 1920,
      volume: 0.5,
      muted: true,
      format: 'jpeg',
      runtime,
    })

    expect(fakeCanvas.width).toBe(1080)
    expect(fakeCanvas.height).toBe(1920)
    expect(jpeg.filename).toBe('Demo-Project-00-00-12-15.jpg')
    expect(jpeg.blob.type).toBe('image/jpeg')
    expect(calls[1]).toEqual({ type: 'image/jpeg', quality: 0.92 })
  })

  it('throws when canvas context is unavailable', async () => {
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => null,
      })),
    })

    await expect(
      exportCurrentFrame({
        projectName: 'Demo',
        clips: [],
        assets: [],
        playhead: 0,
        width: 1280,
        height: 720,
        volume: 1,
        muted: false,
        format: 'png',
      }),
    ).rejects.toThrow('Canvas is not available')
  })

  it('throws when canvas.toBlob returns null', async () => {
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => ({}),
        toBlob: (callback: BlobCallback) => callback(null),
      })),
    })

    const runtime = {
      sync: vi.fn(),
      waitForFrame: vi.fn(async () => undefined),
      draw: vi.fn(),
    }

    await expect(
      exportCurrentFrame({
        projectName: 'Demo',
        clips: [],
        assets: [],
        playhead: 0,
        width: 1280,
        height: 720,
        volume: 1,
        muted: false,
        format: 'jpeg',
        runtime,
      }),
    ).rejects.toThrow('Could not export frame as JPEG.')
  })
})

describe('MediaRuntime.waitForFrame', () => {
  function makeAsset(id: string, kind: 'video' | 'image'): MediaAsset {
    return {
      id,
      name: `${id}.${kind === 'video' ? 'mp4' : 'png'}`,
      kind,
      mimeType: kind === 'video' ? 'video/mp4' : 'image/png',
      duration: 5,
      objectUrl: `blob:${id}`,
      size: 100,
    }
  }

  function makeClip(id: string, assetId: string, kind: 'video' | 'image'): TimelineClip {
    return {
      id,
      trackId: 'track_video',
      assetId,
      kind,
      name: id,
      start: 0,
      duration: 5,
      trimIn: 0,
      trimOut: 5,
      volume: 1,
      opacity: 1,
    }
  }

  it('skips waiting when an active video already has an error', async () => {
    const runtime = new MediaRuntime()
    const video = new EventTarget() as EventTarget & {
      readyState: number
      error: object | null
      seeking: boolean
      currentTime: number
      duration: number
    }
    video.readyState = 0
    video.error = { code: 4 }
    video.seeking = false
    video.currentTime = 0
    video.duration = 5

    ;(runtime as unknown as { videos: Map<string, unknown> }).videos.set('v1', video)
    const start = Date.now()
    await runtime.waitForFrame(
      [makeClip('v1', 'a1', 'video')],
      [makeAsset('a1', 'video')],
      1,
      2000,
    )
    expect(Date.now() - start).toBeLessThan(200)
  })

  it('re-seeks and waits for seeked on a 1-frame offset', async () => {
    const runtime = new MediaRuntime()
    const video = new EventTarget() as EventTarget & {
      readyState: number
      error: object | null
      seeking: boolean
      _currentTime: number
      currentTime: number
      duration: number
    }
    video.readyState = 4
    video.error = null
    video.seeking = false
    video._currentTime = 0
    video.duration = 5
    Object.defineProperty(video, 'currentTime', {
      get: () => video._currentTime,
      set: (value: number) => {
        video._currentTime = value
        video.seeking = true
        setTimeout(() => {
          video.seeking = false
          video.dispatchEvent(new Event('seeked'))
        }, 10)
      },
    })

    ;(runtime as unknown as { videos: Map<string, unknown> }).videos.set('v1', video)
    await runtime.waitForFrame(
      [makeClip('v1', 'a1', 'video')],
      [makeAsset('a1', 'video')],
      1 / 30,
      1000,
    )
    expect(video.currentTime).toBeCloseTo(1 / 30, 5)
    expect(video.seeking).toBe(false)
  })

  it('waits for load when an active image is incomplete', async () => {
    const runtime = new MediaRuntime()
    const image = new EventTarget() as EventTarget & { complete: boolean }
    image.complete = false
    setTimeout(() => {
      image.complete = true
      image.dispatchEvent(new Event('load'))
    }, 10)

    ;(runtime as unknown as { images: Map<string, unknown> }).images.set('img1', image)
    await runtime.waitForFrame(
      [makeClip('c1', 'img1', 'image')],
      [makeAsset('img1', 'image')],
      0.5,
      1000,
    )
    expect(image.complete).toBe(true)
  })
})
