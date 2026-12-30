import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { keyframeAtOrBefore, probeMediaBytes, samplesInRange } from './mediaProbe'

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'demux/fixtures')

function load(name: string): ArrayBuffer {
  const bytes = readFileSync(resolve(fixtures, name))
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

describe('media probe', () => {
  it('reads duration, resolution, codecs and samples from MP4 and WebM fixtures', () => {
    const mp4 = probeMediaBytes(load('tiny.mp4'), 'video/mp4')
    expect(mp4.container).toBe('mp4')
    expect(mp4.tracks.find((track) => track.kind === 'video')?.width).toBe(160)
    expect(mp4.tracks.find((track) => track.kind === 'video')?.codec.startsWith('avc1.')).toBe(true)
    expect(mp4.durationSec).toBeGreaterThan(0.9)
    expect(mp4.videoSamples.length).toBe(30)
    expect(mp4.videoSamples[0]?.keyFrame).toBe(true)

    const webm = probeMediaBytes(load('tiny.webm'), 'video/webm')
    expect(webm.container).toBe('webm')
    expect(webm.tracks.find((track) => track.kind === 'video')?.codec.startsWith('vp09')).toBe(true)
    expect(webm.videoSamples.length).toBe(30)
  })

  it('returns encoded chunks for a time range and the previous keyframe', () => {
    const mp4 = probeMediaBytes(load('tiny.mp4'), 'video/mp4')
    const range = samplesInRange(mp4.videoSamples, 200_000, 500_000)
    expect(range.length).toBeGreaterThan(0)
    expect(keyframeAtOrBefore(mp4.videoSamples, 400_000)?.keyFrame).toBe(true)
  })
})
