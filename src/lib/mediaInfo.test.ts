import { describe, expect, it } from 'vitest'
import { UNKNOWN, buildMediaInfo, formatFileSize, mediaInfoText, parseCodecs } from './mediaInfo'
import type { MediaAsset } from '../types'

const base: MediaAsset = {
  id: 'asset-1',
  name: 'take.webm',
  kind: 'video',
  mimeType: 'video/webm',
  duration: 3.25,
  width: 640,
  height: 360,
  objectUrl: 'blob:http://localhost/take',
  size: 1536,
}

describe('formatFileSize', () => {
  it('uses bytes below a kilobyte', () => {
    expect(formatFileSize(512)).toBe('512 B')
  })

  it('steps through the units', () => {
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(12_400_000)).toBe('11.8 MB')
    expect(formatFileSize(3_000_000_000)).toBe('2.8 GB')
  })

  it('drops the decimal once the number is large', () => {
    expect(formatFileSize(150 * 1024 * 1024)).toBe('150 MB')
  })

  it('reports unknown instead of a wrong number', () => {
    expect(formatFileSize(undefined)).toBe(UNKNOWN)
    expect(formatFileSize(0)).toBe(UNKNOWN)
    expect(formatFileSize(Number.NaN)).toBe(UNKNOWN)
    expect(formatFileSize(-4)).toBe(UNKNOWN)
  })
})

describe('parseCodecs', () => {
  it('reads both codecs from a quoted list', () => {
    expect(parseCodecs('video/mp4; codecs="avc1.42E01E,mp4a.40.2"')).toEqual({
      video: 'avc1.42E01E',
      audio: 'mp4a.40.2',
    })
  })

  it('reads an unquoted list', () => {
    expect(parseCodecs('video/webm;codecs=vp9,opus')).toEqual({ video: 'vp9', audio: 'opus' })
  })

  it('leaves the audio codec unknown for a video-only file', () => {
    expect(parseCodecs('video/mp4; codecs="avc1.42E01E"')).toEqual({
      video: 'avc1.42E01E',
      audio: UNKNOWN,
    })
  })

  it('reports both as unknown when the type carries no codecs', () => {
    expect(parseCodecs('video/webm')).toEqual({ video: UNKNOWN, audio: UNKNOWN })
    expect(parseCodecs('')).toEqual({ video: UNKNOWN, audio: UNKNOWN })
    expect(parseCodecs(undefined)).toEqual({ video: UNKNOWN, audio: UNKNOWN })
  })
})

describe('buildMediaInfo', () => {
  it('lists the video fields in order', () => {
    const labels = buildMediaInfo(base).map((row) => row.label)

    expect(labels).toEqual([
      'File name',
      'Type',
      'Size',
      'Duration',
      'Resolution',
      'Frame rate',
      'Video codec',
      'Audio codec',
      'Channels',
    ])
  })

  it('leaves resolution out for audio and duration out for images', () => {
    const audio = buildMediaInfo({ ...base, kind: 'audio', width: undefined, height: undefined })
    const image = buildMediaInfo({ ...base, kind: 'image', duration: 0 })

    expect(audio.map((row) => row.label)).toContain('Sample rate')
    expect(audio.map((row) => row.label)).not.toContain('Resolution')
    expect(image.map((row) => row.label)).not.toContain('Duration')
    expect(image.map((row) => row.label)).toContain('Resolution')
    expect(image.map((row) => row.label)).not.toContain('Audio codec')
  })

  it('shows stored codec, frame rate and sample rate', () => {
    const rows = buildMediaInfo({
      ...base,
      frameRate: 30,
      videoCodec: 'H.264',
      audioCodec: 'AAC',
      sampleRate: 48000,
      channelCount: 2,
    })
    expect(rows.find((row) => row.label === 'Frame rate')?.value).toBe('30 fps')
    expect(rows.find((row) => row.label === 'Video codec')?.value).toBe('H.264')
    expect(rows.find((row) => row.label === 'Audio codec')?.value).toBe('AAC')
  })

  it('marks every unreadable field as unknown', () => {
    const rows = buildMediaInfo({
      ...base,
      mimeType: '',
      duration: Number.NaN,
      width: undefined,
      height: undefined,
      size: 0,
    })
    const values = rows.filter((row) => row.label !== 'File name').map((row) => row.value)

    expect(values.every((value) => value === UNKNOWN)).toBe(true)
  })

  it('never puts a resolution together from one side only', () => {
    const rows = buildMediaInfo({ ...base, height: undefined })

    expect(rows.find((row) => row.label === 'Resolution')?.value).toBe(UNKNOWN)
  })
})

describe('mediaInfoText', () => {
  it('writes label and value lines with no path or object URL', () => {
    const text = mediaInfoText(base)

    expect(text.split('\n')[0]).toBe('Media info')
    expect(text).toContain('File name: take.webm')
    expect(text).toContain('Resolution: 640×360')
    expect(text).not.toContain('blob:')
    expect(text).not.toContain('http')
  })
})
