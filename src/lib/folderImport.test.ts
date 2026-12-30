import { describe, expect, it } from 'vitest'
import { splitSupportedFiles } from './folderImport'

describe('folder import', () => {
  it('keeps supported media and captions and lists the rest as skipped', () => {
    const result = splitSupportedFiles([
      new File([], 'clip.mp4', { type: 'video/mp4' }),
      new File([], 'notes.txt', { type: 'text/plain' }),
      new File([], 'captions.srt', { type: '' }),
      new File([], 'voice.m4a', { type: '' }),
    ])
    expect(result.files.map((file) => file.name)).toEqual(['clip.mp4', 'captions.srt', 'voice.m4a'])
    expect(result.skipped).toEqual(['notes.txt'])
  })
})
