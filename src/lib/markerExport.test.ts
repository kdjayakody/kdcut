import { describe, expect, it } from 'vitest'
import { exportMarkers, youtubeChapterWarnings } from './markerExport'

const markers = [
  { id: 'b', time: 12, label: 'Body', color: '#fff' },
  { id: 'a', time: 0, label: 'Intro', color: '#fff' },
]

describe('marker export', () => {
  it('writes YouTube chapters, CSV and plain text from sorted markers', () => {
    expect(exportMarkers(markers, 'youtube')).toBe('00:00 Intro\n00:12 Body')
    expect(exportMarkers(markers, 'csv', 30)).toContain('00:00:00:00,0.000,"Intro"')
    expect(exportMarkers(markers, 'text', 30)).toContain('Intro')
  })

  it('warns when the first chapter is late or a chapter is short', () => {
    expect(youtubeChapterWarnings([{ id: 'a', time: 2, label: 'Late', color: '#fff' }])).toContain(
      'The first chapter should start at 00:00.',
    )
    expect(
      youtubeChapterWarnings([
        { id: 'a', time: 0, label: 'A', color: '#fff' },
        { id: 'b', time: 4, label: 'B', color: '#fff' },
      ]).some((line) => line.includes('shorter than 10 seconds')),
    ).toBe(true)
  })
})
