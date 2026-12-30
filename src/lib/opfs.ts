const MEDIA_DIR = 'media'

export interface OpfsMediaRecord {
  id: string
  blob: Blob
  name: string
  mimeType: string
}

function hasOpfs(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function'
}

async function mediaDirectory(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (!hasOpfs()) return null
  try {
    const root = await navigator.storage.getDirectory()
    return await root.getDirectoryHandle(MEDIA_DIR, { create })
  } catch {
    return null
  }
}

function metaName(id: string): string {
  return `${id}.json`
}

export async function opfsAvailable(): Promise<boolean> {
  return (await mediaDirectory(true)) !== null
}

export async function saveOpfsMedia(record: OpfsMediaRecord): Promise<boolean> {
  const dir = await mediaDirectory(true)
  if (!dir) return false
  const file = await dir.getFileHandle(record.id, { create: true })
  const writable = await file.createWritable()
  await writable.write(record.blob)
  await writable.close()
  const meta = await dir.getFileHandle(metaName(record.id), { create: true })
  const metaWritable = await meta.createWritable()
  await metaWritable.write(JSON.stringify({ name: record.name, mimeType: record.mimeType }))
  await metaWritable.close()
  return true
}

export async function loadOpfsMedia(id: string): Promise<OpfsMediaRecord | undefined> {
  const dir = await mediaDirectory(false)
  if (!dir) return undefined
  try {
    const file = await dir.getFileHandle(id)
    const blob = await file.getFile()
    let name = id
    let mimeType = blob.type
    try {
      const metaFile = await (await dir.getFileHandle(metaName(id))).getFile()
      const parsed = JSON.parse(await metaFile.text()) as { name?: string; mimeType?: string }
      if (typeof parsed.name === 'string') name = parsed.name
      if (typeof parsed.mimeType === 'string') mimeType = parsed.mimeType
    } catch {
      // Metadata is optional; the blob is enough to restore playback.
    }
    return { id, blob, name, mimeType }
  } catch {
    return undefined
  }
}

export async function deleteOpfsMedia(id: string): Promise<void> {
  const dir = await mediaDirectory(false)
  if (!dir) return
  await dir.removeEntry(id).catch(() => undefined)
  await dir.removeEntry(metaName(id)).catch(() => undefined)
}

export async function clearOpfsMedia(): Promise<void> {
  if (!hasOpfs()) return
  try {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(MEDIA_DIR, { recursive: true })
  } catch {
    // Nothing stored yet.
  }
}

export async function listOpfsMediaIds(): Promise<string[]> {
  const dir = await mediaDirectory(false)
  if (!dir) return []
  const ids: string[] = []
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'file' && !name.endsWith('.json')) ids.push(name)
  }
  return ids
}
