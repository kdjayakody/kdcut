const key = 'kdcut.previewAudio'

export function readPreviewAudio() {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}')
    return {
      volume: Number.isFinite(value.volume) ? Math.max(0, Math.min(1, value.volume)) : 1,
      muted: value.muted === true,
    }
  } catch {
    return { volume: 1, muted: false }
  }
}

export function savePreviewAudio({ volume, muted }: { volume: number; muted: boolean }) {
  try {
    localStorage.setItem(key, JSON.stringify({ volume, muted }))
  } catch {
    // Storage may be disabled. Playback still works for this session.
  }
}
