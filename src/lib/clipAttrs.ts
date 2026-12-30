import { clampFades, supportsVisualFade } from './fade'
import type { TimelineClip } from '../types'

export interface ClipAttributes {
  fadeIn?: number
  fadeOut?: number
  opacity?: number
  volume?: number
  fontSize?: number
  color?: string
  x?: number
  y?: number
  scale?: number
  rotation?: number
}

export function copyClipAttributes(clip: TimelineClip): ClipAttributes {
  const attrs: ClipAttributes = {}
  if (supportsVisualFade(clip.kind)) {
    attrs.fadeIn = clip.fadeIn ?? 0
    attrs.fadeOut = clip.fadeOut ?? 0
    attrs.opacity = clip.opacity
  }
  if (clip.kind !== 'text' && clip.kind !== 'image') attrs.volume = clip.volume
  if (clip.kind === 'text') {
    attrs.fontSize = clip.fontSize
    attrs.color = clip.color
    attrs.x = clip.x
    attrs.y = clip.y
  }
  if (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated') {
    attrs.scale = clip.scale
    attrs.rotation = clip.rotation
    attrs.x = clip.x
    attrs.y = clip.y
  }
  return attrs
}

export function applyClipAttributes(clip: TimelineClip, attrs: ClipAttributes): TimelineClip {
  const next: TimelineClip = { ...clip }
  if (supportsVisualFade(clip.kind)) {
    if (attrs.opacity !== undefined) next.opacity = attrs.opacity
    if (attrs.fadeIn !== undefined || attrs.fadeOut !== undefined) {
      const clamped = clampFades(attrs.fadeIn ?? clip.fadeIn, attrs.fadeOut ?? clip.fadeOut, clip.duration)
      next.fadeIn = clamped.fadeIn
      next.fadeOut = clamped.fadeOut
      next.fadeInRange = undefined
      next.fadeOutRange = undefined
    }
  }
  if (clip.kind !== 'text' && clip.kind !== 'image' && attrs.volume !== undefined) {
    next.volume = attrs.volume
  }
  if (clip.kind === 'text') {
    if (attrs.fontSize !== undefined) next.fontSize = attrs.fontSize
    if (attrs.color !== undefined) next.color = attrs.color
    if (attrs.x !== undefined) next.x = attrs.x
    if (attrs.y !== undefined) next.y = attrs.y
  }
  if (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'generated') {
    if (attrs.scale !== undefined) next.scale = attrs.scale
    if (attrs.rotation !== undefined) next.rotation = attrs.rotation
    if (attrs.x !== undefined) next.x = attrs.x
    if (attrs.y !== undefined) next.y = attrs.y
  }
  return next
}
