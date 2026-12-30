import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { demuxMedia } from './demuxMedia'

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures')

function load(name: string): ArrayBuffer {
  const bytes = readFileSync(resolve(fixtures, name))
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

describe('demuxMedia', () => {
  it('reads H.264/AAC samples and timestamps from a short MP4', () => {
    const media = demuxMedia(load('tiny.mp4'), 'video/mp4')
    expect(media.container).toBe('mp4')
    expect(media.video?.codec.startsWith('avc1.')).toBe(true)
    expect(media.video?.codedWidth).toBe(160)
    expect(media.video?.codedHeight).toBe(120)
    expect(media.video?.samples.length).toBe(30)
    expect(media.video?.samples[0]?.keyFrame).toBe(true)
    expect(media.video?.description?.byteLength).toBeGreaterThan(8)
    expect(media.audio?.codec).toBe('mp4a.40.2')
    expect(media.audio?.samples.length).toBeGreaterThan(10)
    expect(media.durationSec).toBeGreaterThan(0.9)
    expect(media.durationSec).toBeLessThan(1.2)
  })

  it('reads VP9/Opus samples and timestamps from a short WebM', () => {
    const media = demuxMedia(load('tiny.webm'), 'video/webm')
    expect(media.container).toBe('webm')
    expect(media.video?.codec.startsWith('vp09')).toBe(true)
    expect(media.video?.codedWidth).toBe(160)
    expect(media.video?.samples.length).toBe(30)
    expect(media.video?.samples[0]?.keyFrame).toBe(true)
    expect(media.audio?.codec).toBe('opus')
    expect(media.audio?.samples.length).toBeGreaterThan(10)
    expect(media.durationSec).toBeGreaterThan(0.9)
  })
})
