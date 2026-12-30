import { evaluateClipProp } from './keyframes'
import { clipIsAudible } from './audioMix'
import { fadeGain } from './fade'
import { activeTransitionAt, transitionAudioGains } from './transitions'
import type { TimelineClip, TimelineTransition, Track } from '../types'

export function trackGain(track: Track | undefined): number {
  const gain = track?.gain
  if (!Number.isFinite(gain)) return 1
  return Math.min(2, Math.max(0, gain ?? 1))
}

export function trackPan(track: Track | undefined): number {
  const pan = track?.pan
  if (!Number.isFinite(pan)) return 0
  return Math.min(1, Math.max(-1, pan ?? 0))
}

export function panGains(pan: number): { left: number; right: number } {
  const angle = ((pan + 1) * Math.PI) / 4
  return { left: Math.cos(angle), right: Math.sin(angle) }
}

export function transitionGainForClip(
  clip: TimelineClip,
  clips: TimelineClip[],
  transitions: TimelineTransition[] | undefined,
  playhead: number,
): number {
  const hit = activeTransitionAt(transitions, clips, playhead, clip.trackId)
  if (hit) {
    const gains = transitionAudioGains(hit.transition.type, hit.progress)
    if (clip.id === hit.left.id) return gains.left
    if (clip.id === hit.right.id) return gains.right
  }
  const end = clip.start + clip.duration
  return playhead >= clip.start && playhead < end ? 1 : 0
}

export function clipMixGain(
  clip: TimelineClip,
  clips: TimelineClip[],
  playhead: number,
  tracks: Track[],
  transitions: TimelineTransition[] | undefined,
  masterVolume: number,
  muted: boolean,
): number {
  if (muted || (tracks.length > 0 && !clipIsAudible(clip, tracks))) return 0
  const fade = transitionGainForClip(clip, clips, transitions, playhead)
  if (fade <= 0) return 0
  return Math.max(0, masterVolume * evaluateClipProp(clip, 'volume', playhead) * fade * fadeGain(clip, playhead))
}

export function duckingGain(options: {
  enabled: boolean
  amount: number
  voiceEnergy: number
  threshold?: number
}): number {
  if (!options.enabled) return 1
  const amount = Math.min(1, Math.max(0, options.amount))
  const threshold = options.threshold ?? 0.02
  if (options.voiceEnergy < threshold) return 1
  return Math.max(0, 1 - amount)
}
