export interface TrackRegion {
  x: number
  y: number
  w: number
  h: number
}

export interface TrackPoint {
  time: number
  x: number
  y: number
}

function gray(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

export function matchTemplate(
  frame: Uint8ClampedArray,
  width: number,
  height: number,
  template: Uint8ClampedArray,
  region: TrackRegion,
  search: number,
): TrackRegion {
  const tw = Math.max(2, Math.round(region.w))
  const th = Math.max(2, Math.round(region.h))
  const startX = Math.max(0, Math.round(region.x - search))
  const startY = Math.max(0, Math.round(region.y - search))
  const endX = Math.min(width - tw, Math.round(region.x + search))
  const endY = Math.min(height - th, Math.round(region.y + search))
  let best = Infinity
  let bx = region.x
  let by = region.y
  for (let y = startY; y <= endY; y += 1) {
    for (let x = startX; x <= endX; x += 1) {
      let sad = 0
      for (let j = 0; j < th; j += 2) {
        for (let i = 0; i < tw; i += 2) {
          sad += Math.abs(gray(frame, width, x + i, y + j) - gray(template, tw, i, j))
        }
      }
      if (sad < best) {
        best = sad
        bx = x
        by = y
      }
    }
  }
  return { x: bx, y: by, w: tw, h: th }
}

export function extractTemplate(
  frame: Uint8ClampedArray,
  width: number,
  region: TrackRegion,
): Uint8ClampedArray {
  const tw = Math.max(2, Math.round(region.w))
  const th = Math.max(2, Math.round(region.h))
  const out = new Uint8ClampedArray(tw * th * 4)
  for (let y = 0; y < th; y += 1) {
    for (let x = 0; x < tw; x += 1) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(region.x) + x))
      const sy = Math.round(region.y) + y
      const si = (sy * width + sx) * 4
      const di = (y * tw + x) * 4
      out[di] = frame[si]
      out[di + 1] = frame[si + 1]
      out[di + 2] = frame[si + 2]
      out[di + 3] = 255
    }
  }
  return out
}

export function trackRegionOverFrames(
  frames: Array<{ time: number; data: Uint8ClampedArray; width: number; height: number }>,
  start: TrackRegion,
  search = 18,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): TrackPoint[] {
  if (frames.length === 0) return []
  const template = extractTemplate(frames[0].data, frames[0].width, start)
  let region = { ...start }
  const points: TrackPoint[] = []
  for (let i = 0; i < frames.length; i += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const frame = frames[i]
    region = matchTemplate(frame.data, frame.width, frame.height, template, region, search)
    points.push({
      time: frame.time,
      x: (region.x + region.w / 2) / frame.width,
      y: (region.y + region.h / 2) / frame.height,
    })
    onProgress?.((i + 1) / frames.length)
  }
  return points
}
