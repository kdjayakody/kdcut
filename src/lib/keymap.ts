export interface ShortcutBinding {
  id: string
  label: string
  keys: string[]
}

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { id: 'playPause', label: 'Play / Pause', keys: ['Space'] },
  { id: 'shuttleBack', label: 'Rewind / shuttle backward (-1×, -2×, -4×)', keys: ['J'] },
  { id: 'pause', label: 'Pause playback', keys: ['K'] },
  { id: 'shuttleForward', label: 'Play / shuttle forward (1×, 2×, 4×)', keys: ['L'] },
  { id: 'rateDown', label: 'Slower preview playback', keys: ['Shift+<'] },
  { id: 'rateUp', label: 'Faster preview playback', keys: ['Shift+>'] },
  { id: 'stepBack', label: 'Step backward 1 frame', keys: ['←'] },
  { id: 'stepForward', label: 'Step forward 1 frame', keys: ['→'] },
  { id: 'zoomIn', label: 'Zoom timeline in at playhead', keys: ['=', '+'] },
  { id: 'zoomOut', label: 'Zoom timeline out at playhead', keys: ['-'] },
  { id: 'delete', label: 'Delete selected clip(s) or marker', keys: ['Delete', 'Backspace'] },
  { id: 'copy', label: 'Copy selected clip(s)', keys: ['Ctrl/Cmd + C'] },
  { id: 'paste', label: 'Paste clip(s) at playhead', keys: ['Ctrl/Cmd + V'] },
  { id: 'duplicate', label: 'Duplicate selected clip(s)', keys: ['Ctrl/Cmd + D'] },
  { id: 'search', label: 'Focus media search', keys: ['/'] },
  { id: 'marker', label: 'Add marker at playhead', keys: ['M'] },
  { id: 'prevMarker', label: 'Jump to previous marker', keys: ['['] },
  { id: 'nextMarker', label: 'Jump to next marker', keys: [']'] },
  { id: 'nextCut', label: 'Jump to next cut or marker', keys: ['↓'] },
  { id: 'prevCut', label: 'Jump to previous cut or marker', keys: ['↑'] },
  { id: 'undo', label: 'Undo', keys: ['Ctrl/Cmd + Z'] },
  { id: 'redo', label: 'Redo', keys: ['Ctrl/Cmd + Shift + Z', 'Ctrl + Y'] },
  { id: 'blade', label: 'Blade tool: click a clip to split it', keys: ['B'] },
  { id: 'selectTool', label: 'Return to the select tool', keys: ['A'] },
  { id: 'markIn', label: 'Mark timeline in', keys: ['I'] },
  { id: 'markOut', label: 'Mark timeline out', keys: ['O'] },
  { id: 'copyAttrs', label: 'Copy clip attributes', keys: ['Ctrl/Cmd + Alt + C'] },
  { id: 'pasteAttrs', label: 'Paste clip attributes', keys: ['Ctrl/Cmd + Alt + V'] },
  { id: 'help', label: 'Toggle this shortcuts help modal', keys: ['?'] },
  { id: 'trimMode', label: 'Toggle trim mode', keys: ['T'] },
  { id: 'trimNudgeLeft', label: 'Trim one frame earlier', keys: [','] },
  { id: 'trimNudgeRight', label: 'Trim one frame later', keys: ['.'] },
]

const STORAGE_KEY = 'kdcut.keymap.v1'

export function normalizeChord(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase()
}

export function chordFromEvent(event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string {
  const parts: string[] = []
  if (event.metaKey || event.ctrlKey) parts.push('ctrl/cmd')
  if (event.altKey) parts.push('alt')
  if (event.shiftKey) parts.push('shift')
  const key = event.code === 'Space' ? 'space' : event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase()
  parts.push(key)
  return parts.join('+')
}

export function displayChord(chord: string): string {
  return chord
    .split('+')
    .map((part) => {
      if (part === 'ctrl/cmd') return 'Ctrl/Cmd'
      if (part === 'alt') return 'Alt'
      if (part === 'shift') return 'Shift'
      if (part === 'space') return 'Space'
      if (part === 'arrowleft') return '←'
      if (part === 'arrowright') return '→'
      if (part === 'arrowup') return '↑'
      if (part === 'arrowdown') return '↓'
      return part.length === 1 ? part.toUpperCase() : part
    })
    .join(' + ')
}

function defaultChord(binding: ShortcutBinding): string[] {
  return binding.keys.map((key) => {
    const lower = key.toLowerCase()
    if (lower === 'space') return 'space'
    if (key === '←') return 'arrowleft'
    if (key === '→') return 'arrowright'
    if (key === '↑') return 'arrowup'
    if (key === '↓') return 'arrowdown'
    if (lower.startsWith('ctrl/cmd + alt + ')) return `ctrl/cmd+alt+${lower.slice('ctrl/cmd + alt + '.length)}`
    if (lower.startsWith('ctrl/cmd + shift + ')) return `ctrl/cmd+shift+${lower.slice('ctrl/cmd + shift + '.length)}`
    if (lower.startsWith('ctrl/cmd + ')) return `ctrl/cmd+${lower.slice('ctrl/cmd + '.length)}`
    if (lower.startsWith('ctrl + ')) return `ctrl/cmd+${lower.slice('ctrl + '.length)}`
    if (lower.startsWith('shift+')) return `shift+${lower.slice(6)}`
    return lower
  })
}

export function loadKeymap(): Record<string, string[]> {
  const defaults = Object.fromEntries(DEFAULT_SHORTCUTS.map((item) => [item.id, defaultChord(item)]))
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const next = { ...defaults }
    for (const item of DEFAULT_SHORTCUTS) {
      const value = parsed[item.id]
      if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
        next[item.id] = value.map(normalizeChord)
      }
    }
    return next
  } catch {
    return defaults
  }
}

export function saveKeymap(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Keep the in-memory map if storage is blocked.
  }
}

export function resetKeymap(): Record<string, string[]> {
  const defaults = Object.fromEntries(DEFAULT_SHORTCUTS.map((item) => [item.id, defaultChord(item)]))
  saveKeymap(defaults)
  return defaults
}

export function findConflicts(map: Record<string, string[]>, id: string, chords: string[]): string[] {
  const wanted = new Set(chords.map(normalizeChord))
  const conflicts: string[] = []
  for (const item of DEFAULT_SHORTCUTS) {
    if (item.id === id) continue
    const current = map[item.id] ?? []
    if (current.some((chord) => wanted.has(normalizeChord(chord)))) conflicts.push(item.label)
  }
  return conflicts
}

export function actionForChord(map: Record<string, string[]>, chord: string): string | null {
  const needle = normalizeChord(chord)
  for (const item of DEFAULT_SHORTCUTS) {
    if ((map[item.id] ?? []).some((entry) => normalizeChord(entry) === needle)) return item.id
  }
  return null
}
