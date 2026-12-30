import { encodeGif } from './gifEncoder'
import { renderTimelineFrames, type RenderFramesOptions } from './renderFrames'

export async function exportAnimatedGif(
  options: RenderFramesOptions & { fileName: string; loop?: number },
): Promise<{ blob: Blob; filename: string }> {
  const frames: Array<{ rgba: Uint8ClampedArray; delayCs: number }> = []
  const delayCs = Math.max(2, Math.round(100 / Math.max(1, options.frameRate)))
  await renderTimelineFrames(options, (canvas) => {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas is not available')
    frames.push({
      rgba: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      delayCs,
    })
  })
  return {
    blob: encodeGif({ width: options.width, height: options.height, frames, loop: options.loop ?? 0 }),
    filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.gif`,
  }
}

export async function exportAnimatedWebp(
  options: RenderFramesOptions & { fileName: string },
): Promise<{ blob: Blob; filename: string }> {
  const frames: Blob[] = []
  await renderTimelineFrames(options, async (canvas) => {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result)
        else reject(new Error('This browser cannot encode WebP frames'))
      }, 'image/webp', 0.82)
    })
    frames.push(blob)
  })

  if (frames.length === 1) {
    return { blob: frames[0], filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.webp` }
  }

  // Pack still WebP frames into a simple animated WebP container when the browser encoded them.
  const payloads = await Promise.all(frames.map(async (frame) => new Uint8Array(await frame.arrayBuffer())))
  const blob = muxAnimatedWebp(payloads, options.width, options.height, Math.round(1000 / Math.max(1, options.frameRate)))
  return { blob, filename: `${options.fileName.replace(/\.[a-z0-9]+$/i, '')}.webp` }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function fourCC(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

function u24(value: number): Uint8Array {
  return Uint8Array.from([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff])
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value, true)
  return out
}

function chunk(type: string, payload: Uint8Array): Uint8Array {
  const padded = payload.length % 2 === 1 ? concat([payload, Uint8Array.of(0)]) : payload
  return concat([fourCC(type), u32le(payload.length), padded])
}

function muxAnimatedWebp(frames: Uint8Array[], width: number, height: number, durationMs: number): Blob {
  const vp8x = concat([
    Uint8Array.of(0x02, 0, 0, 0),
    u24(width - 1),
    u24(height - 1),
  ])
  const anim = concat([Uint8Array.of(0, 0, 0, 0), Uint8Array.of(0, 0)])
  const parts = [chunk('VP8X', vp8x), chunk('ANIM', anim)]
  for (const frame of frames) {
    const bitstream = frame.subarray(12) // skip RIFF header of the still WebP
    const anmf = concat([
      u24(0), u24(0),
      u24(width - 1), u24(height - 1),
      u24(durationMs),
      Uint8Array.of(0),
      bitstream,
    ])
    parts.push(chunk('ANMF', anmf))
  }
  const body = concat([fourCC('WEBP'), ...parts])
  const riff = concat([fourCC('RIFF'), u32le(body.length), body])
  const copy = new Uint8Array(riff.byteLength)
  copy.set(riff)
  return new Blob([copy], { type: 'image/webp' })
}

/**
 * Estimate animation size by encoding a few frames spread across the range
 * and scaling their average size by the total frame count.
 */
export async function estimateAnimationBytes(
  kind: 'gif' | 'webp',
  options: RenderFramesOptions,
  samples = 3,
): Promise<number> {
  const frameRate = Math.max(1, options.frameRate)
  const frameCount = Math.max(1, Math.round(Math.max(0.1, options.duration) * frameRate))
  const picks = Math.min(samples, frameCount)
  let total = 0
  for (let i = 0; i < picks; i += 1) {
    const index = Math.min(frameCount - 1, Math.floor(((i + 0.5) * frameCount) / picks))
    await renderTimelineFrames(
      { ...options, startTime: options.startTime + index / frameRate, duration: 1 / frameRate, onProgress: undefined },
      async (canvas) => {
        if (kind === 'gif') {
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          total += encodeGif({
            width: canvas.width,
            height: canvas.height,
            frames: [{ rgba, delayCs: Math.max(2, Math.round(100 / frameRate)) }],
            loop: 0,
          }).size
        } else {
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82))
          total += blob?.size ?? 0
        }
      },
    )
  }
  const average = total / picks
  // Container overhead grows a little with each extra frame.
  return Math.round(average * frameCount + frameCount * 16)
}
