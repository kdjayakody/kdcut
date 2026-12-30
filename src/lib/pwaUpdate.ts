import { registerSW } from 'virtual:pwa-register'

type Listener = () => void

let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined
let updateReady = false
const listeners = new Set<Listener>()

function notify() {
  for (const listener of listeners) listener()
}

export function startServiceWorker() {
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateReady = true
      notify()
    },
  })
}

export function subscribeAppUpdate(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function isAppUpdateReady() {
  return updateReady
}

export function applyAppUpdate() {
  updateReady = false
  notify()
  return updateSW?.(true)
}

export function dismissAppUpdate() {
  updateReady = false
  notify()
}

export function resetAppUpdateForTests() {
  updateSW = undefined
  updateReady = false
  listeners.clear()
}
