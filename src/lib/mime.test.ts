import { describe, expect, it } from 'vitest'
import { ACCEPT_MEDIA, detectKind, extensionForMime } from './mime'

describe('mime helpers', () => {
  it('detects media kinds by MIME type or extension', () => {
    expect(detectKind(new File([], 'clip.mp4', { type: 'video/mp4' }))).toBe('video')
    expect(detectKind(new File([], 'track.wav', { type: '' }))).toBe('audio')
    expect(detectKind(new File([], 'photo.webp', { type: '' }))).toBe('image')
    expect(detectKind(new File([], 'notes.txt', { type: 'text/plain' }))).toBeNull()
    expect(detectKind(new File([], 'voice.m4a', { type: '' }))).toBe('audio')
    expect(detectKind(new File([], 'clip.m4v', { type: '' }))).toBe('video')
    expect(detectKind(new File([], 'loop.gif', { type: '' }))).toBe('image')
    expect(detectKind(new File([], 'tone.aac', { type: '' }))).toBe('audio')
  })

  it('lets the file picker choose m4a, aac, m4v and gif', () => {
    for (const ext of ['.m4a', '.aac', '.m4v', '.gif']) {
      expect(ACCEPT_MEDIA.split(',')).toContain(ext)
    }
  })

  it('maps recorder MIME types to file extensions', () => {
    expect(extensionForMime('video/mp4;codecs=avc1.42E01E')).toBe('mp4')
    expect(extensionForMime('video/webm;codecs=vp9,opus')).toBe('webm')
  })
})
