export interface ExportRange {
  start: number
  end: number
  duration: number
  marked: boolean
}

export function markedExportRange(
  inPoint: number | null | undefined,
  outPoint: number | null | undefined,
  timelineDuration: number,
): ExportRange {
  const duration = Math.max(0, timelineDuration)
  const marked = inPoint != null && outPoint != null && outPoint > inPoint
  const start = marked ? Math.max(0, inPoint) : 0
  const end = marked ? Math.min(duration, outPoint) : duration
  return {
    start,
    end: Math.max(start, end),
    duration: Math.max(0.1, Math.max(start, end) - start),
    marked,
  }
}

export function formatExportSeconds(seconds: number): string {
  return `${seconds.toFixed(2)} s`
}

export function describeExportRange(range: ExportRange): string {
  const span = `${formatExportSeconds(range.start)} – ${formatExportSeconds(range.end)} (${formatExportSeconds(range.duration)})`
  return range.marked ? `In/Out: ${span}` : `Full timeline: ${span}`
}

export function exportMenuHint(range: ExportRange, formatLabel: string): string {
  if (range.marked) {
    return `Marked range ${formatExportSeconds(range.start)} – ${formatExportSeconds(range.end)} as ${formatLabel}. Track mute and solo match preview.`
  }
  return `Full timeline as ${formatLabel}. Track mute and solo match preview.`
}
