export const PROXY_MAX_EDGE = 640
export const PROXY_STORE_PREFIX = 'proxy:'
export const PROXY_PROGRESS_KEY = 'kdcut.proxy.progress.v1'
export const PROXY_ENABLED_KEY = 'kdcut.proxy.enabled.v1'

export interface ProxyProgress {
  assetId: string
  ratio: number
  done: boolean
}

export function proxySize(width: number, height: number, maxEdge = PROXY_MAX_EDGE): { width: number; height: number } {
  const edge = Math.max(width, height)
  if (edge <= maxEdge) {
    return { width: Math.max(2, Math.round(width / 2) * 2), height: Math.max(2, Math.round(height / 2) * 2) }
  }
  const scale = maxEdge / edge
  return {
    width: Math.max(2, Math.round(width * scale / 2) * 2),
    height: Math.max(2, Math.round(height * scale / 2) * 2),
  }
}

export function proxyStoreId(assetId: string): string {
  return `${PROXY_STORE_PREFIX}${assetId}`
}

let proxyEnabledMemory = false

export function loadProxyEnabled(): boolean {
  try {
    const raw = localStorage.getItem(PROXY_ENABLED_KEY)
    if (raw === '1' || raw === '0') return raw === '1'
  } catch {
    // Fall through to the in-memory value.
  }
  return proxyEnabledMemory
}

export function saveProxyEnabled(enabled: boolean): void {
  proxyEnabledMemory = enabled
  try {
    localStorage.setItem(PROXY_ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    // Keep the in-memory value when storage is unavailable.
  }
}

export function loadProxyProgress(): ProxyProgress[] {
  try {
    const raw = localStorage.getItem(PROXY_PROGRESS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ProxyProgress[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveProxyProgress(progress: ProxyProgress[]): void {
  try {
    localStorage.setItem(PROXY_PROGRESS_KEY, JSON.stringify(progress))
  } catch {
    // Ignore quota errors.
  }
}

export function previewAssetUrl(
  asset: { id: string; objectUrl: string },
  proxyUrls: Map<string, string>,
  enabled: boolean,
): string {
  if (!enabled) return asset.objectUrl
  return proxyUrls.get(asset.id) ?? asset.objectUrl
}

export function exportUsesOriginal(): true {
  return true
}
