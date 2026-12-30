import { assetUrl } from './fonts'

export interface BundledSound {
  id: string
  name: string
  category: 'effect' | 'music'
  src: string
}

export const BUNDLED_SOUNDS: BundledSound[] = [
  { id: 'click', name: 'Click', category: 'effect', src: 'sounds/click.wav' },
  { id: 'pop', name: 'Pop', category: 'effect', src: 'sounds/pop.wav' },
  { id: 'whoosh', name: 'Whoosh', category: 'effect', src: 'sounds/whoosh.wav' },
  { id: 'notify', name: 'Notification', category: 'effect', src: 'sounds/notify.wav' },
  { id: 'hit', name: 'Hit', category: 'effect', src: 'sounds/hit.wav' },
  { id: 'bed-calm', name: 'Calm bed', category: 'music', src: 'sounds/bed-calm.wav' },
  { id: 'bed-bright', name: 'Bright bed', category: 'music', src: 'sounds/bed-bright.wav' },
]

const CACHE_NAME = 'kdcut-sounds-v1'

export function searchSounds(query: string, category: 'all' | 'effect' | 'music' = 'all'): BundledSound[] {
  const needle = query.trim().toLowerCase()
  return BUNDLED_SOUNDS.filter((sound) => {
    if (category !== 'all' && sound.category !== category) return false
    if (!needle) return true
    return sound.name.toLowerCase().includes(needle) || sound.id.includes(needle)
  })
}

export async function loadSoundBlob(sound: BundledSound): Promise<Blob> {
  const url = assetUrl(sound.src)
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(url)
    if (cached) return cached.blob()
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not load ${sound.name}`)
    await cache.put(url, response.clone())
    return response.blob()
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${sound.name}`)
  return response.blob()
}
