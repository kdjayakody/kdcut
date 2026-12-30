import { afterEach, describe, expect, it } from 'vitest'
import {
  codecDisplayName,
  listExportFormats,
  resetCodecSupportCache,
  unsupportedMediaMessage,
} from './codecSupport'

afterEach(() => {
  resetCodecSupportCache()
})

describe('codec support', () => {
  it('names common codecs for import errors', () => {
    expect(codecDisplayName('avc1.640028')).toBe('H.264')
    expect(codecDisplayName('hvc1.1.6.L93.B0')).toBe('HEVC/H.265')
    expect(codecDisplayName('vp09.00.10.08')).toBe('VP9')
    expect(unsupportedMediaMessage('phone.mov', 'hvc1.1.6.L93.B0', 'video')).toContain('HEVC/H.265')
    expect(unsupportedMediaMessage('phone.mov', 'hvc1.1.6.L93.B0', 'video')).toContain('phone.mov')
  })

  it('lists MP4 and WebM export choices without contacting the network', async () => {
    const formats = await listExportFormats()
    expect(formats.map((item) => item.container)).toEqual(['mp4', 'webm'])
    expect(formats.every((item) => item.label.length > 0)).toBe(true)
  })
})
