import type { ProjectSnapshot, TimelineClip, Track } from '../types'

const DEFAULT_TRACKS: Track[] = [
  { id: 'track_video', kind: 'video', name: 'V1  Video / Image' },
  { id: 'track_text', kind: 'text', name: 'T1  Text Overlay' },
  { id: 'track_audio', kind: 'audio', name: 'A1  Audio' },
]

export interface ProjectTemplate {
  id: string
  name: string
  builtIn: boolean
  width: number
  height: number
  frameRate: number
  tracks: Track[]
  clips: TimelineClip[]
  markers: ProjectSnapshot['markers']
}

export interface NamedPreset {
  id: string
  name: string
  kind: 'text' | 'grade' | 'effects'
  payload: Record<string, unknown>
}

const TEMPLATE_KEY = 'kdcut.templates.v1'
const PRESET_KEY = 'kdcut.presets.v1'

function titleClip(text: string, y: number): TimelineClip {
  return {
    id: `tmpl_${text.slice(0, 8)}`,
    trackId: 'track_text',
    kind: 'text',
    name: 'Title',
    start: 0.4,
    duration: 3,
    trimIn: 0,
    trimOut: 3,
    volume: 1,
    opacity: 1,
    text,
    fontSize: 52,
    color: '#ffffff',
    x: 0.5,
    y,
  }
}

export const BUILTIN_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'youtube-16-9',
    name: 'YouTube 16:9',
    builtIn: true,
    width: 1920,
    height: 1080,
    frameRate: 30,
    tracks: DEFAULT_TRACKS,
    clips: [titleClip('YouTube title', 0.84)],
    markers: [{ id: 'mk_intro', time: 0, label: 'Intro', color: '#ff6b4a' }],
  },
  {
    id: 'shorts-9-16',
    name: 'Shorts / Reels / TikTok 9:16',
    builtIn: true,
    width: 1080,
    height: 1920,
    frameRate: 30,
    tracks: DEFAULT_TRACKS,
    clips: [titleClip('Short title', 0.18)],
    markers: [{ id: 'mk_hook', time: 0, label: 'Hook', color: '#ff6b4a' }],
  },
  {
    id: 'square-1-1',
    name: 'Square post',
    builtIn: true,
    width: 1080,
    height: 1080,
    frameRate: 30,
    tracks: DEFAULT_TRACKS,
    clips: [titleClip('Square title', 0.84)],
    markers: [],
  },
]

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as T[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeList(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value))
}

export function listTemplates(): ProjectTemplate[] {
  return [...BUILTIN_TEMPLATES, ...readList<ProjectTemplate>(TEMPLATE_KEY)]
}

export function saveTemplate(template: ProjectTemplate): void {
  const custom = readList<ProjectTemplate>(TEMPLATE_KEY).filter((item) => item.id !== template.id)
  custom.push({ ...template, builtIn: false })
  writeList(TEMPLATE_KEY, custom)
}

export function templateFromSnapshot(snapshot: ProjectSnapshot, name: string): ProjectTemplate {
  return {
    id: `tmpl_${Date.now()}`,
    name,
    builtIn: false,
    width: snapshot.width,
    height: snapshot.height,
    frameRate: snapshot.frameRate ?? 30,
    tracks: snapshot.tracks,
    clips: snapshot.clips.filter((clip) => clip.kind === 'text' || clip.kind === 'generated'),
    markers: snapshot.markers ?? [],
  }
}

export function exportTemplateFile(template: ProjectTemplate): Blob {
  return new Blob([JSON.stringify({ format: 'kdcut-template', version: 1, template }, null, 2)], {
    type: 'application/json',
  })
}

export function importTemplateFile(text: string): ProjectTemplate {
  const parsed = JSON.parse(text) as { format?: string; template?: ProjectTemplate }
  if (parsed.format !== 'kdcut-template' || !parsed.template || typeof parsed.template.name !== 'string') {
    throw new Error('This file is not a KDCut template.')
  }
  return { ...parsed.template, builtIn: false, id: `tmpl_${Date.now()}` }
}

export function listPresets(): NamedPreset[] {
  return readList<NamedPreset>(PRESET_KEY)
}

export function savePreset(preset: NamedPreset): void {
  const next = listPresets().filter((item) => item.id !== preset.id)
  next.push(preset)
  writeList(PRESET_KEY, next)
}
