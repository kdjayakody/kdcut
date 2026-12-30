import { detectKind } from './mime'

export interface FolderImportResult {
  files: File[]
  skipped: string[]
}

function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile
}

function isDirectoryEntry(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory
}

async function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const all: FileSystemEntry[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
    if (batch.length === 0) break
    all.push(...batch)
  }
  return all
}

async function walkEntry(entry: FileSystemEntry, files: File[], skipped: string[]): Promise<void> {
  if (isFileEntry(entry)) {
    const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject))
    if (detectKind(file) || file.name.toLowerCase().endsWith('.srt')) files.push(file)
    else skipped.push(file.name)
    return
  }
  if (!isDirectoryEntry(entry)) return
  const children = await readAllEntries(entry.createReader())
  for (const child of children) await walkEntry(child, files, skipped)
}

export async function filesFromDrop(data: DataTransfer): Promise<FolderImportResult> {
  const files: File[] = []
  const skipped: string[] = []
  const items = Array.from(data.items ?? [])
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => Boolean(entry))
  if (entries.length > 0) {
    for (const entry of entries) await walkEntry(entry, files, skipped)
    return { files, skipped }
  }
  for (const file of Array.from(data.files)) {
    if (detectKind(file) || file.name.toLowerCase().endsWith('.srt')) files.push(file)
    else skipped.push(file.name)
  }
  return { files, skipped }
}

export function splitSupportedFiles(list: File[]): FolderImportResult {
  const files: File[] = []
  const skipped: string[] = []
  for (const file of list) {
    if (detectKind(file) || file.name.toLowerCase().endsWith('.srt')) files.push(file)
    else skipped.push(file.name)
  }
  return { files, skipped }
}

async function walkDirectoryHandle(
  handle: FileSystemDirectoryHandle,
  files: File[],
  skipped: string[],
): Promise<void> {
  for await (const entry of handle.values()) {
    if (entry.kind === 'file') {
      const file = await entry.getFile()
      if (detectKind(file) || file.name.toLowerCase().endsWith('.srt')) files.push(file)
      else skipped.push(file.name)
    } else if (entry.kind === 'directory') {
      await walkDirectoryHandle(entry, files, skipped)
    }
  }
}

export async function pickMediaFolder(): Promise<FolderImportResult | null> {
  const picker = (globalThis as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  if (typeof picker !== 'function') return null
  const root = await picker()
  const files: File[] = []
  const skipped: string[] = []
  await walkDirectoryHandle(root, files, skipped)
  return { files, skipped }
}
