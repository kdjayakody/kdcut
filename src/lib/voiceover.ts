export const VOICEOVER_COUNTDOWN_SECONDS = 3

export function voiceoverFileName(startedAt: number): string {
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `voiceover-${stamp}.webm`
}

export function pickVoiceoverMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

export async function requestMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot record from a microphone.')
  }
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false })
}
