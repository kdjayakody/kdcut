import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaAsset } from '../types'
import { DEFAULT_BIN_VIEW, binAssets, isNarrowed, loadBinView, saveBinView } from './mediaBinView'

function asset(name: string, kind: MediaAsset['kind'], duration = 1): MediaAsset {
  return { id: name, name, kind, mimeType: `${kind}/x`, duration, objectUrl: `blob:${name}`, size: 1 }
}

const assets = [
  asset('Harbour.mp4', 'video', 30),
  asset('harbour-theme.mp3', 'audio', 90),
  asset('Sunset.JPG', 'image', 0),
  asset('interview.mov', 'video', 600),
]

const names = (list: MediaAsset[]) => list.map((one) => one.name)

describe('binAssets', () => {
  it('shows everything in the order it was imported by default', () => {
    expect(names(binAssets(assets, DEFAULT_BIN_VIEW))).toEqual([
      'Harbour.mp4',
      'harbour-theme.mp3',
      'Sunset.JPG',
      'interview.mov',
    ])
  })

  it('narrows by the search text, ignoring case and spaces around it', () => {
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, query: '  HARBOUR ' }))).toEqual([
      'Harbour.mp4',
      'harbour-theme.mp3',
    ])
  })

  it('narrows by kind, and the kind and the search text work together', () => {
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, kind: 'video' }))).toEqual(['Harbour.mp4', 'interview.mov'])
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, kind: 'video', query: 'inter' }))).toEqual(['interview.mov'])
  })

  it('orders by name, ignoring case', () => {
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, sort: 'name' }))).toEqual([
      // Punctuation sorts before a letter, so the theme comes before the clip itself.
      'harbour-theme.mp3',
      'Harbour.mp4',
      'interview.mov',
      'Sunset.JPG',
    ])
  })

  it('orders by duration, shortest first, and by kind in the order video, audio, image', () => {
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, sort: 'duration' }))).toEqual([
      'Sunset.JPG',
      'Harbour.mp4',
      'harbour-theme.mp3',
      'interview.mov',
    ])
    expect(names(binAssets(assets, { ...DEFAULT_BIN_VIEW, sort: 'kind' }))).toEqual([
      'Harbour.mp4',
      'interview.mov',
      'harbour-theme.mp3',
      'Sunset.JPG',
    ])
  })

  it('leaves the list it was given alone', () => {
    const given = [...assets]
    binAssets(given, { ...DEFAULT_BIN_VIEW, sort: 'name' })
    expect(names(given)).toEqual(['Harbour.mp4', 'harbour-theme.mp3', 'Sunset.JPG', 'interview.mov'])
  })
})

describe('isNarrowed', () => {
  it('is false only for the view that hides nothing', () => {
    expect(isNarrowed(DEFAULT_BIN_VIEW)).toBe(false)
    expect(isNarrowed({ ...DEFAULT_BIN_VIEW, query: '   ' })).toBe(false)
    expect(isNarrowed({ ...DEFAULT_BIN_VIEW, query: 'harbour' })).toBe(true)
    expect(isNarrowed({ ...DEFAULT_BIN_VIEW, kind: 'audio' })).toBe(true)
  })
})

describe('the saved view', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    })
  })

  it('comes back as it was saved', () => {
    const view = { query: 'sun', sort: 'name', kind: 'image', usage: 'all', label: 'all' } as const
    saveBinView(view)
    expect(loadBinView()).toEqual(view)
  })

  it('falls back to the default when nothing was saved, and to the default fields when what was saved is wrong', () => {
    expect(loadBinView()).toEqual(DEFAULT_BIN_VIEW)
    localStorage.setItem('kdcut.mediaBinView', JSON.stringify({ query: 4, sort: 'size', kind: 'gif' }))
    expect(loadBinView()).toEqual(DEFAULT_BIN_VIEW)
    localStorage.setItem('kdcut.mediaBinView', '{not json')
    expect(loadBinView()).toEqual(DEFAULT_BIN_VIEW)
  })
})
