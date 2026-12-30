import { formatTimecode } from './time'
import type { TimelineMarker } from '../types'

export type MarkerExportFormat = 'youtube' | 'csv' | 'text'

function youtubeTime(seconds: number): string {
  const safe = Math.max(0, seconds)
  const whole = Math.floor(safe)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  const pad = (n: number) => n.toString().padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

function sorted(markers: TimelineMarker[]): TimelineMarker[] {
  return [...markers].sort((a, b) => a.time - b.time || a.label.localeCompare(b.label))
}

export function youtubeChapterWarnings(markers: TimelineMarker[]): string[] {
  const ordered = sorted(markers)
  const warnings: string[] = []
  if (ordered.length === 0) return warnings
  if (ordered[0].time > 0.05) warnings.push('The first chapter should start at 00:00.')
  for (let i = 0; i < ordered.length; i += 1) {
    const next = ordered[i + 1]
    const span = (next ? next.time : Number.POSITIVE_INFINITY) - ordered[i].time
    if (next && span < 10) warnings.push(`"${ordered[i].label || 'Marker'}" is shorter than 10 seconds.`)
  }
  return warnings
}

export function exportMarkers(markers: TimelineMarker[], format: MarkerExportFormat, fps = 30): string {
  const ordered = sorted(markers)
  if (format === 'youtube') {
    return ordered.map((marker) => `${youtubeTime(marker.time)} ${marker.label || 'Marker'}`).join('\n')
  }
  if (format === 'csv') {
    const rows = ['time,seconds,label,color']
    for (const marker of ordered) {
      const label = `"${(marker.label || 'Marker').replace(/"/g, '""')}"`
      rows.push(`${formatTimecode(marker.time, fps)},${marker.time.toFixed(3)},${label},${marker.color}`)
    }
    return rows.join('\n')
  }
  return ordered.map((marker) => `${formatTimecode(marker.time, fps)}  ${marker.label || 'Marker'}`).join('\n')
}
