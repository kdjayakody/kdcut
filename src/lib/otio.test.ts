import { describe, expect, it } from 'vitest'
import { exportEdl, exportOtio, importEdl, importOtio } from './otio'
import type { ProjectSnapshot } from '../types'

function snapshot(fps: number): ProjectSnapshot {
  return {
    version: 1,
    projectName: 'Cut',
    width: 1280,
    height: 720,
    frameRate: fps,
    assets: [{ id: 'a1', name: 'folder/take.mp4', kind: 'video', mimeType: 'video/mp4', duration: 10, size: 12 }],
    tracks: [{ id: 'v1', kind: 'video', name: 'V1' }],
    clips: [{
      id: 'c1', trackId: 'v1', assetId: 'a1', kind: 'video', name: 'take.mp4',
      start: 1, duration: 2, trimIn: 0.5, trimOut: 2.5, volume: 1, opacity: 1,
    }],
    markers: [{ id: 'm1', time: 1, label: 'In', color: '#fff' }],
  }
}

describe('otio and edl', () => {
  it('roundtrips gaps, ranges and markers at common frame rates', () => {
    for (const fps of [24, 25, 30, 29.97]) {
      const imported = importOtio(exportOtio(snapshot(fps))).snapshot
      expect(imported.clips).toHaveLength(1)
      expect(imported.clips[0].start).toBeCloseTo(1, 1)
      expect(imported.clips[0].trimIn).toBeCloseTo(0.5, 1)
      expect(imported.markers?.[0].label).toBe('In')
      expect(exportOtio(snapshot(fps))).not.toContain('folder/')
    }
  })

  it('rejects malformed timelines', () => {
    expect(() => importOtio('nope')).toThrow(/JSON/)
    expect(() => importOtio('{"OTIO_SCHEMA":"Nope"}')).toThrow(/OpenTimelineIO/)
  })

  it('exports EDL clip names without paths', () => {
    const edl = exportEdl(snapshot(30))
    expect(edl).toContain('TITLE: Cut')
    expect(edl).toContain('take.mp4')
    expect(importEdl(edl, 30).clips).toHaveLength(1)
  })
})
