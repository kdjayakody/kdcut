export interface ClosableFrame {
  close: () => void
  timestamp?: number
  displayWidth?: number
  displayHeight?: number
}

interface CacheEntry<T extends ClosableFrame> {
  key: string
  assetId: string
  timeUs: number
  frame: T
  bytes: number
  lastUsed: number
}

export interface FrameCacheStats {
  hits: number
  misses: number
  evictions: number
  entries: number
  bytes: number
  budgetBytes: number
}

function frameBytes(frame: ClosableFrame): number {
  const width = frame.displayWidth ?? 0
  const height = frame.displayHeight ?? 0
  if (width > 0 && height > 0) return width * height * 4
  return 1280 * 720 * 4
}

export class FrameCache<T extends ClosableFrame = ClosableFrame> {
  private entries = new Map<string, CacheEntry<T>>()
  private hits = 0
  private misses = 0
  private evictions = 0
  private clock = 0
  readonly budgetBytes: number

  constructor(budgetBytes = 192 * 1024 * 1024) {
    this.budgetBytes = budgetBytes
  }

  static key(assetId: string, timeUs: number): string {
    return `${assetId}:${Math.round(timeUs)}`
  }

  get(assetId: string, timeUs: number): T | null {
    const key = FrameCache.key(assetId, timeUs)
    const entry = this.entries.get(key)
    if (!entry) {
      this.misses += 1
      return null
    }
    this.hits += 1
    this.clock += 1
    entry.lastUsed = this.clock
    return entry.frame
  }

  peek(assetId: string, timeUs: number): T | null {
    return this.entries.get(FrameCache.key(assetId, timeUs))?.frame ?? null
  }

  nearest(assetId: string, timeUs: number, toleranceUs: number): T | null {
    const exact = this.peek(assetId, timeUs)
    if (exact) return exact
    let best: CacheEntry<T> | null = null
    let bestDelta = toleranceUs
    for (const entry of this.entries.values()) {
      if (entry.assetId !== assetId) continue
      const delta = Math.abs(entry.timeUs - timeUs)
      if (delta <= bestDelta) {
        best = entry
        bestDelta = delta
      }
    }
    if (!best) return null
    this.clock += 1
    best.lastUsed = this.clock
    this.hits += 1
    return best.frame
  }

  set(assetId: string, timeUs: number, frame: T): void {
    const key = FrameCache.key(assetId, timeUs)
    const existing = this.entries.get(key)
    if (existing && existing.frame !== frame) {
      existing.frame.close()
    }
    this.clock += 1
    this.entries.set(key, {
      key,
      assetId,
      timeUs,
      frame,
      bytes: frameBytes(frame),
      lastUsed: this.clock,
    })
    this.evictIfNeeded()
  }

  stats(): FrameCacheStats {
    let bytes = 0
    for (const entry of this.entries.values()) bytes += entry.bytes
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      entries: this.entries.size,
      bytes,
      budgetBytes: this.budgetBytes,
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.frame.close()
    this.entries.clear()
  }

  private evictIfNeeded(): void {
    let bytes = 0
    for (const entry of this.entries.values()) bytes += entry.bytes
    while (bytes > this.budgetBytes && this.entries.size > 1) {
      let oldest: CacheEntry<T> | null = null
      for (const entry of this.entries.values()) {
        if (!oldest || entry.lastUsed < oldest.lastUsed) oldest = entry
      }
      if (!oldest) break
      oldest.frame.close()
      this.entries.delete(oldest.key)
      bytes -= oldest.bytes
      this.evictions += 1
    }
  }
}
