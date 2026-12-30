import { describe, expect, it } from 'vitest'
import {
  exportUsesOriginal,
  loadProxyEnabled,
  previewAssetUrl,
  proxySize,
  saveProxyEnabled,
} from './proxyMedia'

describe('proxy media', () => {
  it('scales 4K sources down for preview', () => {
    expect(proxySize(3840, 2160)).toEqual({ width: 640, height: 360 })
  })

  it('uses proxies for preview and originals for export', () => {
    const urls = new Map([['asset_1', 'blob:proxy']])
    expect(previewAssetUrl({ id: 'asset_1', objectUrl: 'blob:original' }, urls, true)).toBe('blob:proxy')
    expect(previewAssetUrl({ id: 'asset_1', objectUrl: 'blob:original' }, urls, false)).toBe('blob:original')
    expect(exportUsesOriginal()).toBe(true)
  })

  it('remembers the proxy toggle locally', () => {
    saveProxyEnabled(true)
    expect(loadProxyEnabled()).toBe(true)
    saveProxyEnabled(false)
  })
})
