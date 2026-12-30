import type { NestedSequence, TimelineClip, TimelineTransition, Track } from '../types'

export function sequenceDuration(sequence: NestedSequence): number {
  return sequence.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0.1)
}

export function sequenceById(sequences: NestedSequence[] | undefined, id: string | undefined): NestedSequence | undefined {
  if (!id || !sequences) return undefined
  return sequences.find((item) => item.id === id)
}

export function wouldNestInsideSelf(
  sequences: NestedSequence[],
  hostSequenceId: string | null,
  innerSequenceId: string,
): boolean {
  if (!hostSequenceId) return false
  if (hostSequenceId === innerSequenceId) return true
  const seen = new Set<string>()
  const stack = [innerSequenceId]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === hostSequenceId) return true
    if (seen.has(current)) continue
    seen.add(current)
    const sequence = sequenceById(sequences, current)
    if (!sequence) continue
    for (const clip of sequence.clips) {
      if (clip.compoundId) stack.push(clip.compoundId)
    }
  }
  return false
}

export function flattenTimeline(
  clips: TimelineClip[],
  sequences: NestedSequence[] | undefined,
  tracks: Track[],
  transitions: TimelineTransition[] = [],
  depth = 0,
): { clips: TimelineClip[]; tracks: Track[]; transitions: TimelineTransition[] } {
  if (!sequences || sequences.length === 0 || depth > 8) {
    return { clips, tracks, transitions }
  }
  const nextClips: TimelineClip[] = []
  const nextTracks = [...tracks]
  const nextTransitions = [...transitions]
  for (const clip of clips) {
    if (clip.kind !== 'compound' || !clip.compoundId) {
      nextClips.push(clip)
      continue
    }
    const sequence = sequenceById(sequences, clip.compoundId)
    if (!sequence) continue
    const inner = flattenTimeline(sequence.clips, sequences, sequence.tracks, sequence.transitions ?? [], depth + 1)
    const trackMap = new Map<string, string>()
    for (const track of inner.tracks) {
      const mapped = `${clip.id}:${track.id}`
      trackMap.set(track.id, mapped)
      if (!nextTracks.some((item) => item.id === mapped)) {
        nextTracks.push({ ...track, id: mapped, name: `${clip.name} / ${track.name}` })
      }
    }
    const localStart = Math.max(0, clip.trimIn)
    const localEnd = localStart + clip.duration
    for (const innerClip of inner.clips) {
      const innerEnd = innerClip.start + innerClip.duration
      if (innerEnd <= localStart + 1e-9 || innerClip.start >= localEnd - 1e-9) continue
      const overlapStart = Math.max(innerClip.start, localStart)
      const overlapEnd = Math.min(innerEnd, localEnd)
      const startDelta = overlapStart - innerClip.start
      nextClips.push({
        ...innerClip,
        id: `${clip.id}:${innerClip.id}`,
        trackId: trackMap.get(innerClip.trackId) ?? clip.trackId,
        start: clip.start + (overlapStart - localStart),
        duration: Math.max(0.001, overlapEnd - overlapStart),
        trimIn: innerClip.trimIn + startDelta * (innerClip.speed ?? 1),
        opacity: innerClip.opacity * clip.opacity,
        volume: innerClip.volume * clip.volume,
      })
    }
    for (const transition of inner.transitions) {
      nextTransitions.push({
        ...transition,
        id: `${clip.id}:${transition.id}`,
        trackId: trackMap.get(transition.trackId) ?? clip.trackId,
        leftClipId: `${clip.id}:${transition.leftClipId}`,
        rightClipId: `${clip.id}:${transition.rightClipId}`,
      })
    }
  }
  return { clips: nextClips, tracks: nextTracks, transitions: nextTransitions }
}

export function pruneUnusedSequences(sequences: NestedSequence[], clips: TimelineClip[]): NestedSequence[] {
  const used = new Set<string>()
  const visitClips = (items: TimelineClip[]) => {
    for (const clip of items) {
      if (clip.compoundId && !used.has(clip.compoundId)) {
        used.add(clip.compoundId)
        const sequence = sequences.find((item) => item.id === clip.compoundId)
        if (sequence) visitClips(sequence.clips)
      }
    }
  }
  visitClips(clips)
  return sequences.filter((sequence) => used.has(sequence.id))
}
