export interface StorageEstimateView {
  usage: number
  quota: number
  persisted: boolean
  supported: boolean
}

const PERSIST_KEY = 'kdcut.storage.persistAsked'

export async function readStorageEstimate(): Promise<StorageEstimateView> {
  const supported = typeof navigator !== 'undefined' && typeof navigator.storage?.estimate === 'function'
  if (!supported) {
    return { usage: 0, quota: 0, persisted: false, supported: false }
  }
  const estimate = await navigator.storage.estimate()
  let persisted = false
  try {
    persisted = Boolean(await navigator.storage.persisted?.())
  } catch {
    persisted = false
  }
  return {
    usage: estimate.usage ?? 0,
    quota: estimate.quota ?? 0,
    persisted,
    supported: true,
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    localStorage.setItem(PERSIST_KEY, '1')
  } catch {
    // Ignore storage access errors.
  }
  if (typeof navigator === 'undefined' || typeof navigator.storage?.persist !== 'function') {
    return false
  }
  try {
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export function persistAlreadyAsked(): boolean {
  try {
    return localStorage.getItem(PERSIST_KEY) === '1'
  } catch {
    return false
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const rounded = value >= 100 ? Math.round(value).toString() : value.toFixed(1)
  return `${rounded} ${units[unit]}`
}

export async function importWouldExceedQuota(extraBytes: number): Promise<string | null> {
  const estimate = await readStorageEstimate()
  if (!estimate.supported || estimate.quota <= 0) return null
  const remaining = estimate.quota - estimate.usage
  if (extraBytes > remaining) {
    return `This import needs about ${formatBytes(extraBytes)}, but only ${formatBytes(Math.max(0, remaining))} of local storage remains.`
  }
  if (remaining > 0 && extraBytes > remaining * 0.9) {
    return `This import may fill local storage (${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)} used).`
  }
  return null
}

export function quotaErrorMessage(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/quota/i.test(message) || (error instanceof DOMException && error.name === 'QuotaExceededError')) {
    return 'Local storage is full. Remove unused media or free space on this device, then try again.'
  }
  return null
}
