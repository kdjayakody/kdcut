export interface SrtCue {
  start: number
  end: number
  text: string
}

function parseTimestamp(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/.exec(value.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  const millis = Number(match[4].padEnd(3, '0'))
  if (![hours, minutes, seconds, millis].every(Number.isFinite)) return null
  return hours * 3600 + minutes * 60 + seconds + millis / 1000
}

/** Parse a SubRip file into timed caption cues. Invalid blocks are skipped. */
export function parseSrt(source: string): SrtCue[] {
  const blocks = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split(/\n{2,}/)
  const cues: SrtCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trimEnd()).filter((line) => line.trim() !== '')
    if (lines.length < 2) continue
    const timing = lines.find((line) => line.includes('-->'))
    if (!timing) continue
    const [rawStart, rawEnd] = timing.split('-->').map((part) => part.trim().split(/\s+/)[0] ?? '')
    const start = parseTimestamp(rawStart)
    const end = parseTimestamp(rawEnd)
    if (start === null || end === null || end <= start) continue
    const text = lines.slice(lines.indexOf(timing) + 1).join('\n').replace(/<[^>]+>/g, '').trim()
    if (!text) continue
    cues.push({ start, end, text })
  }
  return cues
}
