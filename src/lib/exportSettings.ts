export const EXPORT_SETTINGS_KEY = 'kdcut.export.settings.v1'

export const EXPORT_RESOLUTIONS = ['project', '720p', '1080p', '4k'] as const
export type ExportResolution = (typeof EXPORT_RESOLUTIONS)[number]

export const EXPORT_FRAME_RATES = [24, 25, 30, 60] as const
export type ExportFrameRate = (typeof EXPORT_FRAME_RATES)[number]

export const EXPORT_QUALITIES = ['draft', 'standard', 'high'] as const
export type ExportQuality = (typeof EXPORT_QUALITIES)[number]

export const EXPORT_CONTAINERS = ['webm', 'mp4'] as const
export type ExportContainerSetting = (typeof EXPORT_CONTAINERS)[number]

export interface ExportSettings {
  resolution: ExportResolution
  frameRate: ExportFrameRate
  quality: ExportQuality
  fileName: string
  container: ExportContainerSetting
  transparent: boolean
  targetSizeMb: number | null
  smartExport: boolean
  extraTargets: string[]
}

export const QUALITY_BITRATES: Record<ExportQuality, number> = {
  draft: 2_500_000,
  standard: 6_000_000,
  high: 12_000_000,
}

export function defaultExportFileName(projectName: string, date = new Date()): string {
  const safe = projectName.trim().replace(/[<>:"/\\|?*\s]+/g, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'kdcut-project'
  const stamp = date.toISOString().slice(0, 10)
  return `${safe}-${stamp}`
}

export function defaultExportSettings(projectName: string): ExportSettings {
  return {
    resolution: 'project',
    frameRate: 30,
    quality: 'standard',
    fileName: defaultExportFileName(projectName),
    container: 'webm',
    transparent: false,
    targetSizeMb: null,
    smartExport: false,
    extraTargets: [],
  }
}

export function resolveExportSize(
  resolution: ExportResolution,
  projectWidth: number,
  projectHeight: number,
): { width: number; height: number } {
  if (resolution === 'project') return { width: projectWidth, height: projectHeight }
  const target = resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : 2160
  const aspect = projectWidth / Math.max(1, projectHeight)
  if (aspect >= 1) {
    const height = target
    const width = Math.round(height * aspect / 2) * 2
    return { width, height }
  }
  const width = target
  const height = Math.round(width / aspect / 2) * 2
  return { width, height }
}

export function estimateExportBytes(durationSec: number, quality: ExportQuality, hasAudio = true): number {
  const video = QUALITY_BITRATES[quality]
  const audio = hasAudio ? 128_000 : 0
  return Math.max(0, durationSec) * (video + audio) / 8
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function loadExportSettings(projectName: string): ExportSettings {
  const fallback = defaultExportSettings(projectName)
  try {
    const raw = localStorage.getItem(EXPORT_SETTINGS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<ExportSettings>
    return {
      resolution: EXPORT_RESOLUTIONS.includes(parsed.resolution as ExportResolution)
        ? parsed.resolution as ExportResolution
        : fallback.resolution,
      frameRate: EXPORT_FRAME_RATES.includes(parsed.frameRate as ExportFrameRate)
        ? parsed.frameRate as ExportFrameRate
        : fallback.frameRate,
      quality: EXPORT_QUALITIES.includes(parsed.quality as ExportQuality)
        ? parsed.quality as ExportQuality
        : fallback.quality,
      fileName: typeof parsed.fileName === 'string' && parsed.fileName.trim()
        ? parsed.fileName.trim()
        : fallback.fileName,
      container: EXPORT_CONTAINERS.includes(parsed.container as ExportContainerSetting)
        ? parsed.container as ExportContainerSetting
        : fallback.container,
      transparent: parsed.transparent === true,
      targetSizeMb: typeof parsed.targetSizeMb === 'number' && parsed.targetSizeMb > 0 ? parsed.targetSizeMb : null,
      smartExport: parsed.smartExport === true,
      extraTargets: Array.isArray(parsed.extraTargets)
        ? parsed.extraTargets.filter((item): item is string => typeof item === 'string')
        : [],
    }
  } catch {
    return fallback
  }
}

export function saveExportSettings(settings: ExportSettings): void {
  try {
    localStorage.setItem(EXPORT_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Ignore quota errors; export still uses the in-memory settings.
  }
}

export function sanitizeExportFileName(name: string, extension: string): string {
  const base = name.trim().replace(/\.[a-z0-9]+$/i, '').replace(/[<>:"/\\|?*\s]+/g, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'kdcut-export'
  return `${base}.${extension}`
}
