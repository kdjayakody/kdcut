/** Keep normal filename separators as preferred line breaks. */
export function nameParts(name: string): string[] {
  return name.split(/(?<=[-_. ])/u).filter(Boolean)
}

/** Fit a name into the available lines, retaining both ends and the extension. */
export function fitMediaName(name: string, fits: (candidate: string) => boolean): string {
  if (fits(name)) return name
  const chars = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name), (part) => part.segment)
  const dot = chars.lastIndexOf('.')
  const extension = dot > 0 ? chars.length - dot : 1
  const candidate = (kept: number) => {
    const tail = Math.min(kept - 1, Math.max(extension, Math.floor(kept / 2)))
    return `${chars.slice(0, kept - tail).join('')}…${chars.slice(chars.length - tail).join('')}`
  }
  // The shortest useful form has a beginning and a complete extension. If
  // even that cannot fit (e.g. an unusually long extension), keep both ends.
  let low = Math.min(chars.length - 1, extension + 1)
  if (low < 2 || !fits(candidate(low))) low = 2
  let high = chars.length - 1
  let best = chars.length > 2 ? candidate(2) : name
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const shortened = candidate(middle)
    if (fits(shortened)) {
      best = shortened
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return best
}
