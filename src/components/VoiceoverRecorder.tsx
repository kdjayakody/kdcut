import { useEffect, useRef, useState } from 'react'
import { saveMediaBlob } from '../lib/mediaStore'
import { createId } from '../lib/ids'
import { pickVoiceoverMimeType, requestMicrophone, VOICEOVER_COUNTDOWN_SECONDS, voiceoverFileName } from '../lib/voiceover'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'

export function VoiceoverRecorder() {
  const playhead = useProjectStore((state) => state.playhead)
  const setPlaying = useProjectStore((state) => state.setPlaying)
  const addRecordedVoiceover = useProjectStore((state) => state.addRecordedVoiceover)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [recording, setRecording] = useState(false)
  const [level, setLevel] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const startRef = useRef(0)
  const startPlayhead = useRef(0)
  const meterRef = useRef<number>(0)

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    if (meterRef.current) cancelAnimationFrame(meterRef.current)
  }, [])

  const stopMeter = () => {
    if (meterRef.current) cancelAnimationFrame(meterRef.current)
    meterRef.current = 0
    setLevel(0)
  }

  const startMeter = (stream: MediaStream) => {
    const ctx = new AudioContext()
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    const tick = () => {
      analyser.getFloatTimeDomainData(data)
      let peak = 0
      for (const sample of data) peak = Math.max(peak, Math.abs(sample))
      setLevel(peak)
      meterRef.current = requestAnimationFrame(tick)
    }
    meterRef.current = requestAnimationFrame(tick)
  }

  const finish = async (mimeType: string) => {
    const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' })
    const startedAt = startRef.current
    const duration = Math.max(0.1, (performance.now() - startedAt) / 1000)
    const id = createId('asset')
    await saveMediaBlob({ id, blob, name: voiceoverFileName(Date.now()), mimeType: blob.type || 'audio/webm' })
    const asset: MediaAsset = {
      id,
      name: voiceoverFileName(Date.now()),
      kind: 'audio',
      mimeType: blob.type || 'audio/webm',
      duration,
      objectUrl: URL.createObjectURL(blob),
      size: blob.size,
    }
    addRecordedVoiceover(asset, startPlayhead.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    stopMeter()
    setRecording(false)
    setPlaying(false)
  }

  const beginRecording = async () => {
    try {
      const stream = await requestMicrophone()
      streamRef.current = stream
      startMeter(stream)
      const mimeType = pickVoiceoverMimeType()
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        void finish(recorder.mimeType)
      }
      recorderRef.current = recorder
      startRef.current = performance.now()
      startPlayhead.current = useProjectStore.getState().playhead
      recorder.start()
      setRecording(true)
      setPlaying(true)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Microphone access was denied.'
      setStatusMessage(message)
    }
  }

  const onRecord = () => {
    if (recording) {
      recorderRef.current?.stop()
      return
    }
    setCountdown(VOICEOVER_COUNTDOWN_SECONDS)
    let left = VOICEOVER_COUNTDOWN_SECONDS
    const timer = window.setInterval(() => {
      left -= 1
      if (left <= 0) {
        window.clearInterval(timer)
        setCountdown(null)
        void beginRecording()
      } else {
        setCountdown(left)
      }
    }, 1000)
  }

  return (
    <div className="voiceover-recorder" data-testid="voiceover-recorder">
      <button type="button" className="btn" data-testid="record-voiceover" onClick={onRecord}>
        {recording ? 'Stop recording' : countdown !== null ? `Recording in ${countdown}` : 'Record voiceover'}
      </button>
      <span className="voiceover-level" data-testid="voiceover-level" aria-label="Microphone level">
        <span style={{ width: `${Math.round(level * 100)}%` }} />
      </span>
      <span className="hint">Starts at {playhead.toFixed(2)} s. Audio stays on this device.</span>
    </div>
  )
}
