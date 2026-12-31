import { describe, expect, it } from 'vitest'
import { describeRecorderFormat, detectKind, extensionForMime } from './mime'

describe('mime helpers', () => {
  it('detects media kinds by MIME type or extension', () => {
    expect(detectKind(new File([], 'clip.mp4', { type: 'video/mp4' }))).toBe('video')
    expect(detectKind(new File([], 'track.wav', { type: '' }))).toBe('audio')
    expect(detectKind(new File([], 'photo.webp', { type: '' }))).toBe('image')
    expect(detectKind(new File([], 'notes.txt', { type: 'text/plain' }))).toBeNull()
  })

  it('maps recorder MIME types to file extensions', () => {
    expect(extensionForMime('video/mp4;codecs=avc1.42E01E')).toBe('mp4')
    expect(extensionForMime('video/webm;codecs=vp9,opus')).toBe('webm')
  })
})

describe('describeRecorderFormat', () => {
  it('names the WebM container and the codecs inside it', () => {
    expect(describeRecorderFormat('video/webm;codecs=vp9,opus')).toBe('WebM (VP9 + Opus)')
    expect(describeRecorderFormat('video/webm;codecs=vp8')).toBe('WebM (VP8)')
    expect(describeRecorderFormat('video/webm')).toBe('WebM')
  })

  it('names the MP4 container and the codecs inside it', () => {
    expect(describeRecorderFormat('video/mp4;codecs=avc1.42E01E,mp4a.40.2')).toBe('MP4 (H.264 + AAC)')
    expect(describeRecorderFormat('video/mp4')).toBe('MP4')
  })

  it('has no label when the browser supports no format', () => {
    expect(describeRecorderFormat('')).toBeNull()
  })
})
