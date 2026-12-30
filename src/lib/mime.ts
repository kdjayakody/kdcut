const VIDEO_EXT = ['.mp4', '.webm', '.mov', '.m4v']
const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac']
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic', '.heif', '.hif']

export const ACCEPT_MEDIA =
  'video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp3,image/png,image/jpeg,image/webp,image/heic,image/heif,.mp4,.webm,.mov,.mp3,.wav,.ogg,.png,.jpg,.jpeg,.webp,.heic,.heif'

export function detectKind(file: File): 'video' | 'audio' | 'image' | null {
  const name = file.name.toLowerCase()
  if (file.type.startsWith('video/') || VIDEO_EXT.some((ext) => name.endsWith(ext))) {
    return 'video'
  }
  if (file.type.startsWith('audio/') || AUDIO_EXT.some((ext) => name.endsWith(ext))) {
    return 'audio'
  }
  if (file.type.startsWith('image/') || IMAGE_EXT.some((ext) => name.endsWith(ext))) {
    return 'image'
  }
  return null
}

export function pickRecorderMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ]
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type
    }
  }
  return ''
}

export function extensionForMime(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'mp4'
  return 'webm'
}
