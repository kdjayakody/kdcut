import type { TimelineClip, Track } from '../types'

export const RENDER_CACHE_DIR = 'kdcut-render-cache'
export const DEFAULT_RENDER_CACHE_LIMIT = 256 * 1024 * 1024
export const RENDER_SEGMENT_SECONDS = 1

export interface RenderSegmentKey {
  index: number
  start: number
  end: number
  key: string
}

export interface RenderCacheEntry {
  key: string
  bytes: number
  lastUsed: number
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16)
}

export function segmentContentKey(
  clips: TimelineClip[],
  tracks: Track[],
  start: number,
  end: number,
): string {
  const affecting = clips
    .filter((clip) => clip.start < end && clip.start + clip.duration > start)
    .map((clip) => JSON.stringify(clip))
    .sort()
  const trackState = tracks.map((track) => `${track.id}:${track.hidden ? 1 : 0}:${track.muted ? 1 : 0}`).join('|')
  return hashString(`${start.toFixed(3)}:${end.toFixed(3)}:${trackState}:${affecting.join(';')}`)
}

export function planRenderSegments(
  clips: TimelineClip[],
  tracks: Track[],
  start: number,
  end: number,
  segmentSeconds = RENDER_SEGMENT_SECONDS,
): RenderSegmentKey[] {
  const segments: RenderSegmentKey[] = []
  let index = 0
  for (let time = start; time < end - 1e-6; time += segmentSeconds) {
    const segEnd = Math.min(end, time + segmentSeconds)
    segments.push({
      index,
      start: time,
      end: segEnd,
      key: segmentContentKey(clips, tracks, time, segEnd),
    })
    index += 1
  }
  return segments
}

export function invalidateChangedSegments(
  previous: RenderSegmentKey[],
  next: RenderSegmentKey[],
): string[] {
  const prev = new Map(previous.map((segment) => [segment.index, segment.key]))
  return next.filter((segment) => prev.get(segment.index) !== segment.key).map((segment) => segment.key)
}

export function evictLeastRecentlyUsed(
  entries: RenderCacheEntry[],
  limitBytes: number,
): { keep: RenderCacheEntry[]; remove: RenderCacheEntry[] } {
  const ordered = [...entries].sort((a, b) => a.lastUsed - b.lastUsed)
  const keep: RenderCacheEntry[] = []
  const remove: RenderCacheEntry[] = []
  let total = ordered.reduce((sum, entry) => sum + entry.bytes, 0)
  for (const entry of ordered) {
    if (total > limitBytes) {
      remove.push(entry)
      total -= entry.bytes
    } else {
      keep.push(entry)
    }
  }
  return { keep, remove }
}

async function cacheRoot(): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(RENDER_CACHE_DIR, { create: true })
}

export async function writeRenderSegment(key: string, blob: Blob): Promise<void> {
  const dir = await cacheRoot()
  if (!dir) return
  const handle = await dir.getFileHandle(`${key}.bin`, { create: true })
  const writable = await handle.createWritable()
  await writable.write(blob)
  await writable.close()
}

export async function readRenderSegment(key: string): Promise<Blob | null> {
  try {
    const dir = await cacheRoot()
    if (!dir) return null
    const handle = await dir.getFileHandle(`${key}.bin`)
    return await handle.getFile()
  } catch {
    return null
  }
}

export async function clearRenderCache(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return
  const root = await navigator.storage.getDirectory()
  await root.removeEntry(RENDER_CACHE_DIR, { recursive: true }).catch(() => undefined)
}
