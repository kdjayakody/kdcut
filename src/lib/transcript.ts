import type { ProjectTranscript, TimelineClip, TranscriptWord } from '../types'

const FILLERS = new Set(['um', 'uh', 'ah', 'erm', 'hmm', 'අ', 'ம்'])

export function wordsForClip(transcript: ProjectTranscript | undefined, clipId: string): TranscriptWord[] {
  return transcript?.words.filter((word) => word.clipId === clipId) ?? []
}

export function fillerRanges(words: TranscriptWord[]): Array<{ start: number; end: number }> {
  return words
    .filter((word) => FILLERS.has(word.text.replace(/[^\p{L}]/gu, '').toLowerCase()))
    .map((word) => ({ start: word.start, end: word.end }))
}

export function pauseRanges(words: TranscriptWord[], minPause: number): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  const sorted = [...words].sort((a, b) => a.start - b.start)
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const gap = sorted[i + 1].start - sorted[i].end
    if (gap >= minPause) ranges.push({ start: sorted[i].end, end: sorted[i + 1].start })
  }
  return ranges
}

export function mergeRanges(ranges: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const merged: Array<{ start: number; end: number }> = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end + 1e-4) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

export function shiftTranscript(transcript: ProjectTranscript, cutStart: number, cutEnd: number): ProjectTranscript {
  const delta = Math.max(0, cutEnd - cutStart)
  return {
    ...transcript,
    words: transcript.words
      .filter((word) => word.end <= cutStart || word.start >= cutEnd)
      .map((word) => (word.start >= cutEnd ? { ...word, start: word.start - delta, end: word.end - delta } : word)),
  }
}

export function clipAtTranscriptTime(clips: TimelineClip[], time: number): TimelineClip | undefined {
  return clips.find((clip) => (clip.kind === 'video' || clip.kind === 'audio') && time >= clip.start && time < clip.start + clip.duration)
}
