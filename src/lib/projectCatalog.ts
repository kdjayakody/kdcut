export interface ProjectRecord {
  id: string
  name: string
  updatedAt: number
  thumbnail?: string
  storage: 'browser' | 'folder'
}

const CATALOG_KEY = 'kdcut.projects.v1'
const CURRENT_KEY = 'kdcut.currentProject.v1'
const LEGACY_SNAPSHOT = 'kdcut.project.v1'

export function snapshotKey(projectId: string): string {
  return `kdcut.project.v1.${projectId}`
}

export function historyKey(projectId: string): string {
  return `kdcut.project.history.v1.${projectId}`
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function loadCatalog(): ProjectRecord[] {
  const parsed = readJson<ProjectRecord[]>(CATALOG_KEY)
  if (!Array.isArray(parsed)) return []
  return parsed.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
}

export function saveCatalog(records: ProjectRecord[]): boolean {
  return writeJson(CATALOG_KEY, records)
}

export function currentProjectId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY)
  } catch {
    return null
  }
}

export function setCurrentProjectId(id: string | null): void {
  try {
    if (id) localStorage.setItem(CURRENT_KEY, id)
    else localStorage.removeItem(CURRENT_KEY)
  } catch {
    // Ignore storage access errors.
  }
}

export function upsertProject(record: ProjectRecord): void {
  const catalog = loadCatalog().filter((item) => item.id !== record.id)
  catalog.unshift(record)
  saveCatalog(catalog)
}

export function removeProjectRecord(id: string): void {
  saveCatalog(loadCatalog().filter((item) => item.id !== id))
  try {
    localStorage.removeItem(snapshotKey(id))
    localStorage.removeItem(historyKey(id))
  } catch {
    // Ignore storage access errors.
  }
}

export function migrateLegacyProject(createId: () => string): string | null {
  const catalog = loadCatalog()
  if (catalog.length > 0) return currentProjectId() ?? catalog[0].id
  let raw: string | null = null
  try {
    raw = localStorage.getItem(LEGACY_SNAPSHOT)
  } catch {
    return null
  }
  if (!raw) return null
  const id = createId()
  try {
    localStorage.setItem(snapshotKey(id), raw)
    const history = localStorage.getItem('kdcut.project.history.v1')
    if (history) localStorage.setItem(historyKey(id), history)
  } catch {
    return null
  }
  let name = 'Untitled project'
  try {
    const parsed = JSON.parse(raw) as { projectName?: string }
    if (typeof parsed.projectName === 'string' && parsed.projectName.trim()) name = parsed.projectName
  } catch {
    // Keep the default name.
  }
  upsertProject({ id, name, updatedAt: Date.now(), storage: 'browser' })
  setCurrentProjectId(id)
  return id
}
