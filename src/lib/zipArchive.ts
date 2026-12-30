export interface ZipBlobEntry {
  name: string
  blob: Blob
}

function crc32Update(crc: number, data: Uint8Array): number {
  let next = crc
  for (let i = 0; i < data.length; i += 1) {
    next ^= data[i]
    for (let bit = 0; bit < 8; bit += 1) {
      next = (next >>> 1) ^ (next & 1 ? 0xedb88320 : 0)
    }
  }
  return next
}

async function crc32Blob(blob: Blob): Promise<number> {
  let crc = 0xffffffff
  const reader = blob.stream().getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    crc = crc32Update(crc, value)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2)
  new DataView(out.buffer).setUint16(0, value, true)
  return out
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value, true)
  return out
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function asBlobPart(bytes: Uint8Array): BlobPart {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

/** Store-only ZIP written as Blob parts so large media is not copied into one buffer. */
export async function buildStoreZipFromBlobs(entries: ZipBlobEntry[]): Promise<Blob> {
  const parts: BlobPart[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name)
    const crc = await crc32Blob(entry.blob)
    const size = entry.blob.size
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(size),
      u32(size),
      u16(name.length),
      u16(0),
      name,
    ])
    parts.push(asBlobPart(local), entry.blob)
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(size),
      u32(size),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ])
    centrals.push(central)
    offset += local.length + size
  }

  const centralDir = concat(centrals)
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ])
  parts.push(asBlobPart(centralDir), asBlobPart(end))
  return new Blob(parts, { type: 'application/zip' })
}

export interface ZipReadEntry {
  name: string
  blob: Blob
}

function findEnd(bytes: Uint8Array): number {
  const min = Math.max(0, bytes.length - 22 - 0xffff)
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      return i
    }
  }
  return -1
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot unpack compressed ZIP entries.')
  }
  const stream = new Blob([asBlobPart(data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function readZipEntries(source: Blob): Promise<ZipReadEntry[]> {
  if (source.size < 22) throw new Error('This file is not a valid ZIP archive.')
  const tailSize = Math.min(source.size, 22 + 0xffff)
  const tail = new Uint8Array(await source.slice(source.size - tailSize).arrayBuffer())
  const endAt = findEnd(tail)
  if (endAt < 0) throw new Error('This file is not a valid ZIP archive.')
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  const count = view.getUint16(endAt + 10, true)
  const centralSize = view.getUint32(endAt + 12, true)
  const centralOffset = view.getUint32(endAt + 16, true)
  if (count > 10_000) throw new Error('This archive has too many files.')
  if (centralOffset + centralSize > source.size) throw new Error('This archive is truncated.')

  const central = new Uint8Array(await source.slice(centralOffset, centralOffset + centralSize).arrayBuffer())
  const centralView = new DataView(central.buffer, central.byteOffset, central.byteLength)
  const entries: ZipReadEntry[] = []
  let cursor = 0
  for (let i = 0; i < count; i += 1) {
    if (cursor + 46 > central.length) throw new Error('This archive directory is damaged.')
    if (centralView.getUint32(cursor, true) !== 0x02014b50) throw new Error('This archive directory is damaged.')
    const method = centralView.getUint16(cursor + 10, true)
    const compressed = centralView.getUint32(cursor + 20, true)
    const uncompressed = centralView.getUint32(cursor + 24, true)
    const nameLen = centralView.getUint16(cursor + 28, true)
    const extraLen = centralView.getUint16(cursor + 30, true)
    const commentLen = centralView.getUint16(cursor + 32, true)
    const localOffset = centralView.getUint32(cursor + 42, true)
    const name = new TextDecoder().decode(central.slice(cursor + 46, cursor + 46 + nameLen))
    cursor += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/')) continue
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw new Error('This archive contains an unsafe path.')
    }
    const localHeader = new Uint8Array(await source.slice(localOffset, localOffset + 30).arrayBuffer())
    if (localHeader.length < 30) throw new Error('This archive is truncated.')
    const localView = new DataView(localHeader.buffer, localHeader.byteOffset, localHeader.byteLength)
    if (localView.getUint32(0, true) !== 0x04034b50) throw new Error('This archive is damaged.')
    const localNameLen = localView.getUint16(26, true)
    const localExtraLen = localView.getUint16(28, true)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const packed = source.slice(dataStart, dataStart + compressed)
    let blob: Blob
    if (method === 0) {
      blob = packed
    } else if (method === 8) {
      const inflated = await inflate(new Uint8Array(await packed.arrayBuffer()))
      if (inflated.length !== uncompressed) throw new Error('This archive entry is damaged.')
      blob = new Blob([asBlobPart(inflated)])
    } else {
      throw new Error('This archive uses an unsupported compression method.')
    }
    entries.push({ name, blob })
  }
  return entries
}
