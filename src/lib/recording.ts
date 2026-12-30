export type RecordSource = 'screen' | 'camera' | 'screen-camera'

export function recordingFileName(source: RecordSource, startedAt: number): string {
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `${source}-recording-${stamp}.webm`
}

export function pickRecordingMimeType(): string {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

export async function requestScreenStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('This browser cannot record the screen.')
  }
  try {
    return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Screen recording permission was denied. The project was not changed.')
    }
    throw new Error('Screen recording could not start. The project was not changed.')
  }
}

export async function requestCameraStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot record from a camera.')
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Camera permission was denied. The project was not changed.')
    }
    throw new Error('Camera recording could not start. The project was not changed.')
  }
}

export async function writeRecordingChunks(id: string, chunks: Blob[]): Promise<Blob> {
  const blob = new Blob(chunks, { type: chunks[0]?.type || 'video/webm' })
  const storage = navigator.storage as StorageManager & {
    getDirectory?: () => Promise<FileSystemDirectoryHandle>
  }
  if (typeof storage?.getDirectory === 'function') {
    try {
      const root = await storage.getDirectory()
      const dir = await root.getDirectoryHandle('recordings', { create: true })
      const handle = await dir.getFileHandle(`${id}.webm`, { create: true })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } catch {
      // IndexedDB remains the durable store when OPFS is unavailable.
    }
  }
  return blob
}
