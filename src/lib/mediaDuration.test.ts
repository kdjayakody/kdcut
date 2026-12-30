import { describe, expect, it } from 'vitest'
import { chooseMediaDuration, readWebmDurationSeconds } from './mediaDuration'

function vint(value: number): number[] {
  if (value < 0x7f) return [0x80 | value]
  throw new Error('test helper only encodes small sizes')
}

function element(id: number[], payload: number[]): number[] {
  return [...id, ...vint(payload.length), ...payload]
}

function float64(value: number): number[] {
  const buffer = new ArrayBuffer(8)
  new DataView(buffer).setFloat64(0, value)
  return [...new Uint8Array(buffer)]
}

function webmWithDuration(durationMs: number): ArrayBuffer {
  const timecodeScale = element([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]) // 1_000_000 ns
  const duration = element([0x44, 0x89], float64(durationMs))
  const info = element([0x15, 0x49, 0xa9, 0x66], [...timecodeScale, ...duration])
  const segment = element([0x18, 0x53, 0x80, 0x67], info)
  const header = element([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01])
  return new Uint8Array([...header, ...segment]).buffer
}

describe('chooseMediaDuration', () => {
  it('prefers the decoded end timestamp when metadata is missing', () => {
    expect(chooseMediaDuration({
      elementDuration: Number.POSITIVE_INFINITY,
      seekableEnd: 4.969,
      decodedEnd: 4.969,
    })).toBe(4.969)
  })

  it('uses a matching container duration when the element agrees', () => {
    expect(chooseMediaDuration({
      containerDuration: 16.52,
      elementDuration: 16.5,
    })).toBe(16.52)
  })

  it('returns 0 when every source is unusable', () => {
    expect(chooseMediaDuration({
      elementDuration: Number.POSITIVE_INFINITY,
      seekableEnd: 0,
    })).toBe(0)
  })
})

describe('readWebmDurationSeconds', () => {
  it('reads Duration from the Segment Info element', () => {
    expect(readWebmDurationSeconds(webmWithDuration(16520))).toBeCloseTo(16.52, 5)
  })

  it('returns null when Duration is absent', () => {
    const header = element([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01])
    const info = element([0x15, 0x49, 0xa9, 0x66], element([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]))
    const segment = element([0x18, 0x53, 0x80, 0x67], info)
    expect(readWebmDurationSeconds(new Uint8Array([...header, ...segment]).buffer)).toBeNull()
  })
})
