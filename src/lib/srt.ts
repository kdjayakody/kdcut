export interface SrtCue {
  start: number
  end: number
  text: string
}

function parseStamp(value: string): number {
  const match = value.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/)
  if (!match) return 0
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4].padEnd(3, '0')) / 1000
}

export function parseSrt(raw: string): SrtCue[] {
  const blocks = raw.replace(/\r/g, '').split(/\n\n+/)
  const cues: SrtCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim())
    if (lines.length < 2) continue
    const timing = lines.find((line) => line.includes('-->'))
    if (!timing) continue
    const [startRaw, endRaw] = timing.split('-->')
    const text = lines.slice(lines.indexOf(timing) + 1).join('\n').trim()
    if (!text) continue
    cues.push({ start: parseStamp(startRaw), end: parseStamp(endRaw), text })
  }
  return cues
}

export function formatSrt(cues: SrtCue[]): string {
  const stamp = (seconds: number) => {
    const ms = Math.max(0, Math.round(seconds * 1000))
    const h = Math.floor(ms / 3_600_000)
    const m = Math.floor((ms % 3_600_000) / 60_000)
    const s = Math.floor((ms % 60_000) / 1000)
    const milli = ms % 1000
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(milli).padStart(3, '0')}`
  }
  return cues
    .map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}`)
    .join('\n\n')
}
