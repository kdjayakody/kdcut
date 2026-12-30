import { clamp } from './time'
import type { TimelineClip } from '../types'

export interface ColorFilter {
  brightness: number
  contrast: number
  saturation: number
  grayscale: number
}

export const DEFAULT_COLOR_FILTER: ColorFilter = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  grayscale: 0,
}

export function clipColorFilter(clip: Pick<TimelineClip, 'brightness' | 'contrast' | 'saturation' | 'grayscale'>): ColorFilter {
  return {
    brightness: Number.isFinite(clip.brightness) ? clamp(clip.brightness ?? 0, -1, 1) : 0,
    contrast: Number.isFinite(clip.contrast) ? clamp(clip.contrast ?? 1, 0, 2) : 1,
    saturation: Number.isFinite(clip.saturation) ? clamp(clip.saturation ?? 1, 0, 2) : 1,
    grayscale: Number.isFinite(clip.grayscale) ? clamp(clip.grayscale ?? 0, 0, 1) : 0,
  }
}

export function colorFilterActive(filter: ColorFilter): boolean {
  return filter.brightness !== 0 || filter.contrast !== 1 || filter.saturation !== 1 || filter.grayscale !== 0
}

export function colorFilterCss(filter: ColorFilter): string {
  return `brightness(${1 + filter.brightness}) contrast(${filter.contrast}) saturate(${filter.saturation}) grayscale(${filter.grayscale})`
}

/** Apply brightness, contrast, saturation and grayscale to RGBA pixels in place. */
export function applyColorFilterToPixels(data: Uint8ClampedArray, filter: ColorFilter): void {
  if (!colorFilterActive(filter)) return
  const brightness = filter.brightness * 255
  const contrast = filter.contrast
  const saturation = filter.saturation
  const grayMix = filter.grayscale
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] + brightness
    let g = data[i + 1] + brightness
    let b = data[i + 2] + brightness
    r = (r - 128) * contrast + 128
    g = (g - 128) * contrast + 128
    b = (b - 128) * contrast + 128
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = luma + (r - luma) * saturation
    g = luma + (g - luma) * saturation
    b = luma + (b - luma) * saturation
    r = r + (luma - r) * grayMix
    g = g + (luma - g) * grayMix
    b = b + (luma - b) * grayMix
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
  }
}
