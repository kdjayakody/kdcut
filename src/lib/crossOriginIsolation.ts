export function isCrossOriginIsolated(): boolean {
  return typeof globalThis !== 'undefined' && Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated)
}

export function canUseSharedMemory(): boolean {
  return isCrossOriginIsolated() && typeof SharedArrayBuffer !== 'undefined'
}

export async function ensureCrossOriginIsolation(): Promise<boolean> {
  if (isCrossOriginIsolated()) return true
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const base = import.meta.env.BASE_URL || '/'
    await navigator.serviceWorker.register(`${base}coi-serviceworker.js`)
    if (!isCrossOriginIsolated() && typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('kdcut.coi.reload')) {
      sessionStorage.setItem('kdcut.coi.reload', '1')
      window.location.reload()
    }
  } catch {
    return false
  }
  return isCrossOriginIsolated()
}

export function wasmThreadCount(): number {
  if (!canUseSharedMemory()) return 1
  return Math.max(1, navigator.hardwareConcurrency || 1)
}
