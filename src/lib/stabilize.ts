export interface MotionSample {
  time: number
  dx: number
  dy: number
}

export interface StabilizePath {
  samples: MotionSample[]
  crop: number
}

function gray(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
}

export function estimateTranslation(
  prev: Uint8ClampedArray,
  next: Uint8ClampedArray,
  width: number,
  height: number,
  search = 8,
): { dx: number; dy: number } {
  let best = Infinity
  let dx = 0
  let dy = 0
  const step = 2
  for (let oy = -search; oy <= search; oy += 1) {
    for (let ox = -search; ox <= search; ox += 1) {
      let sad = 0
      let count = 0
      for (let y = search; y < height - search; y += step) {
        for (let x = search; x < width - search; x += step) {
          sad += Math.abs(gray(prev, width, x, y) - gray(next, width, x + ox, y + oy))
          count += 1
        }
      }
      const score = sad / Math.max(1, count)
      if (score < best) {
        best = score
        dx = ox
        dy = oy
      }
    }
  }
  return { dx, dy }
}

export function buildStabilizePath(
  frames: Array<{ time: number; data: Uint8ClampedArray; width: number; height: number }>,
  strength: number,
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): StabilizePath {
  const raw: MotionSample[] = [{ time: frames[0]?.time ?? 0, dx: 0, dy: 0 }]
  let accX = 0
  let accY = 0
  for (let i = 1; i < frames.length; i += 1) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const motion = estimateTranslation(frames[i - 1].data, frames[i].data, frames[i].width, frames[i].height)
    accX += motion.dx
    accY += motion.dy
    raw.push({ time: frames[i].time, dx: accX, dy: accY })
    onProgress?.(i / Math.max(1, frames.length - 1) * 0.8)
  }
  const radius = Math.max(1, Math.round(2 + strength * 10))
  const samples = raw.map((sample, index) => {
    let sx = 0
    let sy = 0
    let count = 0
    for (let j = Math.max(0, index - radius); j <= Math.min(raw.length - 1, index + radius); j += 1) {
      sx += raw[j].dx
      sy += raw[j].dy
      count += 1
    }
    const width = frames[0]?.width ?? 1
    const height = frames[0]?.height ?? 1
    return {
      time: sample.time,
      dx: (sample.dx - sx / count) / width,
      dy: (sample.dy - sy / count) / height,
    }
  })
  let max = 0
  for (const sample of samples) max = Math.max(max, Math.abs(sample.dx), Math.abs(sample.dy))
  const crop = Math.min(0.25, Math.max(0.02, max * (0.6 + strength)))
  onProgress?.(1)
  return { samples, crop }
}

export function correctionAt(path: StabilizePath, time: number, strength: number): { dx: number; dy: number; scale: number } {
  if (path.samples.length === 0) return { dx: 0, dy: 0, scale: 1 }
  let nearest = path.samples[0]
  for (const sample of path.samples) {
    if (Math.abs(sample.time - time) < Math.abs(nearest.time - time)) nearest = sample
  }
  const scale = 1 + path.crop * Math.max(0, Math.min(1, strength))
  return { dx: nearest.dx * strength, dy: nearest.dy * strength, scale }
}
