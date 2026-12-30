import { describe, expect, it } from 'vitest'
import { detectBeats, makeClickTrack } from './beatDetect'
import { syncByAudio } from './audioSync'
import { blendRgba, interpolateFlow, slowMoFraction } from './frameInterp'
import { trackRegionOverFrames } from './motionTrack'
import { detectSubjectCenter, reframeOffset, smoothCenters } from './saliency'
import { buildStabilizePath, correctionAt } from './stabilize'
import { upscaleRgba } from './upscale'
import { bandEnergy, isolateVocals } from './vocalIsolate'

function tone(sampleRate: number, seconds: number, freq: number, amp = 0.4): Float32Array {
  const out = new Float32Array(Math.round(sampleRate * seconds))
  for (let i = 0; i < out.length; i += 1) out[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate) * amp
  return out
}

function mix(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length)
  for (let i = 0; i < a.length; i += 1) out[i] = a[i] + (b[i] ?? 0)
  return out
}

function solid(width: number, height: number, rgb: [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgb[0]
    data[i * 4 + 1] = rgb[1]
    data[i * 4 + 2] = rgb[2]
    data[i * 4 + 3] = 255
  }
  return data
}

function paintSquare(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  size: number,
  rgb: [number, number, number],
): void {
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const px = x + i
      const py = y + j
      if (px < 0 || py < 0 || px >= width) continue
      const index = (py * width + px) * 4
      data[index] = rgb[0]
      data[index + 1] = rgb[1]
      data[index + 2] = rgb[2]
      data[index + 3] = 255
    }
  }
}

describe('on-device classical tools', () => {
  it('separates a repeating tone from a changing voice-like tone', () => {
    const sampleRate = 8000
    const music = tone(sampleRate, 1.2, 440, 0.35)
    const voice = new Float32Array(music.length)
    for (let i = 0; i < voice.length; i += 1) {
      const t = i / sampleRate
      const env = t > 0.3 && t < 0.9 ? 0.45 : 0
      voice[i] = Math.sin(2 * Math.PI * 180 * t) * env
    }
    const mixed = mix(music, voice)
    const isolated = isolateVocals(mixed, mixed, sampleRate, 'voice')
    const musicStem = isolateVocals(mixed, mixed, sampleRate, 'music')
    const voiceRatio = bandEnergy(isolated.left, sampleRate, 180) / Math.max(1e-6, bandEnergy(isolated.left, sampleRate, 440))
    const mixRatio = bandEnergy(mixed, sampleRate, 180) / Math.max(1e-6, bandEnergy(mixed, sampleRate, 440))
    expect(voiceRatio).toBeGreaterThan(mixRatio)
    expect(bandEnergy(musicStem.left, sampleRate, 440)).toBeGreaterThan(bandEnergy(musicStem.left, sampleRate, 180) * 0.4)
  })

  it('places beat markers within 50 ms of a steady click track', () => {
    const sampleRate = 8000
    const clicks = makeClickTrack(sampleRate, 120, 4)
    const result = detectBeats(clicks, sampleRate, 'beat')
    expect(result.beats.length).toBeGreaterThan(4)
    for (let t = 0; t < 4; t += 0.5) {
      const nearest = result.beats.reduce((best, beat) => (Math.abs(beat - t) < Math.abs(best - t) ? beat : best), result.beats[0])
      expect(Math.abs(nearest - t)).toBeLessThan(0.05)
    }
  })

  it('syncs a delayed copy within one 30 fps frame', () => {
    const sampleRate = 8000
    const reference = new Float32Array(sampleRate * 2)
    for (let i = 0; i < reference.length; i += 1) {
      reference[i] = Math.sin(i * 0.17) * 0.2 + Math.sin(i * 0.041) * 0.3
    }
    reference[1200] = 1
    reference[4100] = -0.9
    const delay = Math.round(0.2 * sampleRate)
    const candidate = new Float32Array(reference.length)
    candidate.set(reference.subarray(0, reference.length - delay), delay)
    const sync = syncByAudio(reference, candidate, sampleRate)
    expect(Math.abs(sync.offset + 0.2)).toBeLessThan(1 / 30)
  })

  it('upscales a constant image without changing its colour', () => {
    const src = solid(4, 4, [20, 40, 60])
    const up = upscaleRgba(src, 4, 4, 2)
    expect(up.width).toBe(8)
    expect(up.height).toBe(8)
    expect(up.data[0]).toBeGreaterThan(15)
    expect(up.data[1]).toBeGreaterThan(35)
    expect(up.data[2]).toBeGreaterThan(55)
  })

  it('finds a bright subject away from the corner', () => {
    const width = 32
    const height = 32
    const data = solid(width, height, [8, 8, 8])
    paintSquare(data, width, 20, 6, 6, [240, 220, 200])
    const center = detectSubjectCenter(data, width, height)
    expect(center.x).toBeGreaterThan(0.45)
    expect(center.y).toBeLessThan(0.55)
    const smoothed = smoothCenters([center, { x: 0.2, y: 0.2, score: 1 }], 0.4)
    expect(smoothed).toHaveLength(2)
    const offset = reframeOffset(center, 16 / 9, 9 / 16)
    expect(offset.x).toBeGreaterThan(0)
  })

  it('tracks a moving square across frames', () => {
    const width = 40
    const height = 24
    const frames = [0, 1, 2, 3].map((step) => {
      const data = solid(width, height, [10, 10, 10])
      paintSquare(data, width, 4 + step * 3, 8, 6, [250, 250, 40])
      return { time: step / 10, data, width, height }
    })
    const points = trackRegionOverFrames(frames, { x: 4, y: 8, w: 6, h: 6 }, 8)
    expect(points[3].x).toBeGreaterThan(points[0].x)
  })

  it('reduces synthetic camera jitter after stabilization', () => {
    const width = 32
    const height = 24
    const frames = [0, 1, 2, 3, 4, 5].map((step) => {
      const data = solid(width, height, [12, 16, 20])
      const jitter = step % 2 === 0 ? 0 : 3
      paintSquare(data, width, 10 + jitter, 8, 8, [220, 80, 40])
      return { time: step / 10, data, width, height }
    })
    const path = buildStabilizePath(frames, 1)
    const raw = Math.abs(3)
    const corrected = Math.abs(correctionAt(path, 0.1, 1).dx)
    expect(path.crop).toBeGreaterThan(0)
    expect(corrected).toBeLessThanOrEqual(raw)
  })

  it('blends and flow-interpolates in-between frames', () => {
    const a = solid(8, 8, [0, 0, 0])
    const b = solid(8, 8, [200, 0, 0])
    const blended = blendRgba(a, b, 0.5)
    expect(blended[0]).toBeGreaterThan(80)
    expect(blended[0]).toBeLessThan(120)
    const flowed = interpolateFlow(a, b, 8, 8, 0.5, 4, 2)
    expect(flowed[0]).toBeGreaterThan(50)
    const sample = slowMoFraction(0.04, 1 / 30)
    expect(sample.frac).toBeGreaterThanOrEqual(0)
    expect(sample.frac).toBeLessThan(1)
  })
})
