import type { ExportContainerSetting, ExportFrameRate, ExportResolution } from './exportSettings'

export interface ExportTarget {
  id: string
  label: string
  aspect: '16:9' | '9:16' | '1:1'
  width: number
  height: number
  resolution: ExportResolution
  frameRate: ExportFrameRate
  container: ExportContainerSetting
  suffix: string
}

export interface TargetFraming {
  x: number
  y: number
  scale: number
}

export const DEFAULT_EXPORT_TARGETS: ExportTarget[] = [
  { id: 'youtube', label: 'YouTube 16:9', aspect: '16:9', width: 1920, height: 1080, resolution: '1080p', frameRate: 30, container: 'mp4', suffix: '-16x9' },
  { id: 'shorts', label: 'Shorts 9:16', aspect: '9:16', width: 1080, height: 1920, resolution: '1080p', frameRate: 30, container: 'mp4', suffix: '-9x16' },
  { id: 'feed', label: 'Feed 1:1', aspect: '1:1', width: 1080, height: 1080, resolution: '1080p', frameRate: 30, container: 'mp4', suffix: '-1x1' },
]

export function exportTargetFileName(base: string, target: ExportTarget): string {
  const clean = base.replace(/\.[a-z0-9]+$/i, '')
  return `${clean}${target.suffix}.${target.container}`
}

export function framingForTarget(
  clip: { targetFraming?: Record<string, TargetFraming>; x?: number; y?: number; scale?: number },
  targetId: string,
): TargetFraming {
  return clip.targetFraming?.[targetId] ?? { x: clip.x ?? 0.5, y: clip.y ?? 0.5, scale: clip.scale ?? 1 }
}

export function withTargetFraming<T extends { targetFraming?: Record<string, TargetFraming> }>(
  clip: T,
  targetId: string,
  framing: TargetFraming,
): T {
  return {
    ...clip,
    targetFraming: { ...(clip.targetFraming ?? {}), [targetId]: framing },
  }
}

export interface QueueItemProgress {
  id: string
  progress: number
  status: 'pending' | 'running' | 'done' | 'cancelled' | 'error'
}

export function queueProgress(items: QueueItemProgress[]): number {
  if (items.length === 0) return 0
  return items.reduce((sum, item) => sum + item.progress, 0) / items.length
}
