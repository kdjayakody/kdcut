/** EBML IDs used when a WebM file stores its duration in the Segment Info element. */
const ID_SEGMENT = 0x18538067
const ID_INFO = 0x1549a966
const ID_TIMECODE_SCALE = 0x2ad7b1
const ID_DURATION = 0x4489

interface Vint {
  value: number
  length: number
  unknown: boolean
}

function readVint(bytes: Uint8Array, offset: number, keepMarker: boolean): Vint | null {
  if (offset >= bytes.length) return null
  const first = bytes[offset]
  if (first === 0) return null
  let length = 1
  let mask = 0x80
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1
    length += 1
  }
  if (length > 8 || offset + length > bytes.length) return null
  let value = keepMarker ? first : first & (mask - 1)
  let unknown = !keepMarker && (first & (mask - 1)) === mask - 1
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + bytes[offset + i]
    if (!keepMarker && bytes[offset + i] !== 0xff) unknown = false
  }
  return { value, length, unknown }
}

function readFloat(bytes: Uint8Array, offset: number, size: number): number | null {
  if (size !== 4 && size !== 8) return null
  if (offset + size > bytes.length) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, size)
  const value = size === 4 ? view.getFloat32(0) : view.getFloat64(0)
  return Number.isFinite(value) ? value : null
}

function readUnsigned(bytes: Uint8Array, offset: number, size: number): number | null {
  if (size < 1 || size > 8 || offset + size > bytes.length) return null
  let value = 0
  for (let i = 0; i < size; i += 1) value = value * 256 + bytes[offset + i]
  return value
}

/**
 * Reads a finite duration from a WebM/Matroska header when the muxer wrote one.
 * MediaRecorder files usually omit Duration, so callers still need the media element.
 */
export function readWebmDurationSeconds(buffer: ArrayBuffer): number | null {
  const bytes = new Uint8Array(buffer)
  let offset = 0
  const limit = Math.min(bytes.length, 1_000_000)

  const enter = (end: number, visit: (id: number, dataStart: number, dataEnd: number) => number | null): number | null => {
    while (offset < end && offset < limit) {
      const id = readVint(bytes, offset, true)
      if (!id) return null
      offset += id.length
      const size = readVint(bytes, offset, false)
      if (!size) return null
      offset += size.length
      const dataStart = offset
      const dataEnd = size.unknown ? end : Math.min(end, dataStart + size.value)
      const found = visit(id.value, dataStart, dataEnd)
      if (found !== null) return found
      offset = dataEnd
    }
    return null
  }

  let durationTicks: number | null = null
  let timecodeScale = 1_000_000

  const scanInfo = (start: number, end: number) => {
    offset = start
    enter(end, (id, dataStart, dataEnd) => {
      const size = dataEnd - dataStart
      if (id === ID_TIMECODE_SCALE) {
        const scale = readUnsigned(bytes, dataStart, size)
        if (scale && scale > 0) timecodeScale = scale
      } else if (id === ID_DURATION) {
        durationTicks = readFloat(bytes, dataStart, size)
      }
      return null
    })
  }

  enter(bytes.length, (id, dataStart, dataEnd) => {
    if (id !== ID_SEGMENT) return null
    offset = dataStart
    enter(dataEnd, (childId, childStart, childEnd) => {
      if (childId === ID_INFO) scanInfo(childStart, childEnd)
      return null
    })
    return durationTicks !== null ? durationTicks : null
  })

  if (durationTicks === null || durationTicks <= 0) return null
  return (durationTicks * timecodeScale) / 1e9
}

export function finitePositive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Picks the most trustworthy duration from the sources browsers actually expose.
 * Decoded timestamps win when metadata is missing or disagrees by more than a frame.
 */
export function chooseMediaDuration(input: {
  containerDuration?: number | null
  elementDuration?: number | null
  seekableEnd?: number | null
  decodedEnd?: number | null
}): number {
  const decoded = finitePositive(input.decodedEnd)
  const seekable = finitePositive(input.seekableEnd)
  const element = finitePositive(input.elementDuration)
  const container = finitePositive(input.containerDuration)
  const measured = decoded ?? seekable ?? element ?? container
  if (measured === null) return 0

  // MediaRecorder WebM often reports Infinity until a seek, then a value a frame or
  // two short of the wall-clock recording. Prefer the decoded end when we have it.
  if (decoded !== null) return decoded
  if (container !== null && (element === null || Math.abs(container - element) <= 0.05)) {
    return container
  }
  return measured
}

function waitForEvent(target: EventTarget, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => {
      cleanup()
      resolve()
    }, timeoutMs)
    const done = () => {
      cleanup()
      resolve()
    }
    const cleanup = () => {
      globalThis.clearTimeout(timer)
      target.removeEventListener(event, done)
    }
    target.addEventListener(event, done, { once: true })
  })
}

async function seekMedia(media: HTMLMediaElement, time: number): Promise<void> {
  const seeked = waitForEvent(media, 'seeked', 1500)
  try {
    media.currentTime = time
  } catch {
    return
  }
  await seeked
}

async function decodedEndTime(media: HTMLMediaElement): Promise<number | null> {
  const video = media as HTMLVideoElement
  if (typeof video.requestVideoFrameCallback !== 'function') return null
  try {
    media.muted = true
    await media.play()
  } catch {
    return null
  }

  return new Promise((resolve) => {
    let last = 0
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      media.pause()
      resolve(last > 0 ? last : null)
    }
    const timer = globalThis.setTimeout(finish, 4000)
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      last = meta.mediaTime
      if (media.ended) {
        globalThis.clearTimeout(timer)
        finish()
        return
      }
      video.requestVideoFrameCallback(onFrame)
    }
    video.requestVideoFrameCallback(onFrame)
    media.addEventListener('ended', () => {
      globalThis.clearTimeout(timer)
      finish()
    }, { once: true })
  })
}

export async function resolveHtmlMediaDuration(
  media: HTMLMediaElement,
  containerDuration?: number | null,
): Promise<number> {
  if (finitePositive(media.duration) && finitePositive(containerDuration)) {
    return chooseMediaDuration({
      containerDuration,
      elementDuration: media.duration,
      seekableEnd: media.seekable.length ? media.seekable.end(media.seekable.length - 1) : null,
    })
  }

  if (!finitePositive(media.duration)) {
    const durationChanged = waitForEvent(media, 'durationchange', 1500)
    await seekMedia(media, 1e10)
    if (!finitePositive(media.duration)) await durationChanged
  }

  const seekableEnd = media.seekable.length ? media.seekable.end(media.seekable.length - 1) : null
  let decodedEnd: number | null = null
  // Decode only when the element still has no finite duration after the seek.
  if (!finitePositive(media.duration) && seekableEnd === null) {
    decodedEnd = await decodedEndTime(media)
  }

  try {
    media.currentTime = 0
  } catch {
    // Ignore reset failures on incomplete media.
  }

  return chooseMediaDuration({
    containerDuration,
    elementDuration: media.duration,
    seekableEnd,
    decodedEnd,
  })
}
