import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { muxMp4 } from './mp4Muxer'
import { muxWebm } from '../webmMuxer'

function ffprobe(path: string): string {
  const result = spawnSync('ffprobe', ['-hide_banner', '-show_format', '-show_streams', path], { encoding: 'utf8' })
  return `${result.stdout}\n${result.stderr}`
}

describe('container muxers', () => {
  it('writes an MP4 with a finite duration that ffprobe can read', async () => {
    const blob = muxMp4({
      width: 160,
      height: 120,
      videoSamples: [
        { data: new Uint8Array([0, 0, 0, 1, 0x65, 1, 2, 3]), timestampUs: 0, durationUs: 33_333, keyFrame: true },
        { data: new Uint8Array([0, 0, 0, 1, 0x41, 4, 5, 6]), timestampUs: 33_333, durationUs: 33_333, keyFrame: false },
      ],
    })
    expect(blob.type).toBe('video/mp4')
    const dir = mkdtempSync(join(tmpdir(), 'kdcut-mp4-'))
    const path = join(dir, 'out.mp4')
    writeFileSync(path, Buffer.from(await blob.arrayBuffer()))
    const probe = ffprobe(path)
    expect(probe).toMatch(/Duration: 00:00:00\.0/)
    expect(probe).not.toMatch(/Duration: N\/A/)
  })

  it('writes a WebM whose container duration is present', async () => {
    const blob = muxWebm({
      width: 160,
      height: 120,
      durationMs: 1000,
      videoCodec: 'V_VP9',
      frames: [
        { timestampMs: 0, keyFrame: true, data: new Uint8Array([0, 1, 2, 3]) },
        { timestampMs: 33, keyFrame: false, data: new Uint8Array([4, 5, 6, 7]) },
      ],
    })
    const dir = mkdtempSync(join(tmpdir(), 'kdcut-webm-'))
    const path = join(dir, 'out.webm')
    writeFileSync(path, Buffer.from(await blob.arrayBuffer()))
    const probe = spawnSync('ffprobe', ['-hide_banner', '-show_entries', 'format=duration', '-of', 'default=nw=1', path], { encoding: 'utf8' })
    expect(probe.stdout).toContain('duration=1.')
  })
})
