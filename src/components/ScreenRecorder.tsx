import { useRef, useState } from 'react'
import { importMediaBlob } from '../lib/media'
import { pickRecordingMimeType, recordingFileName, requestCameraStream, requestScreenStream, writeRecordingChunks, type RecordSource } from '../lib/recording'
import { useProjectStore } from '../store/projectStore'

export function ScreenRecorder() {
  const addRecordedMedia = useProjectStore((state) => state.addRecordedMedia)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)
  const [recording, setRecording] = useState<RecordSource | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamsRef = useRef<MediaStream[]>([])
  const startedAt = useRef(0)

  const stopTracks = () => {
    for (const stream of streamsRef.current) stream.getTracks().forEach((track) => track.stop())
    streamsRef.current = []
  }

  const start = async (source: RecordSource) => {
    try {
      const streams: MediaStream[] = []
      if (source === 'screen' || source === 'screen-camera') streams.push(await requestScreenStream())
      if (source === 'camera' || source === 'screen-camera') streams.push(await requestCameraStream())
      streamsRef.current = streams
      const combined = new MediaStream(streams.flatMap((stream) => stream.getTracks()))
      const mimeType = pickRecordingMimeType()
      const recorder = mimeType ? new MediaRecorder(combined, { mimeType }) : new MediaRecorder(combined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.start(1000)
      recorderRef.current = recorder
      startedAt.current = Date.now()
      setRecording(source)
    } catch (error) {
      stopTracks()
      setStatusMessage(error instanceof Error ? error.message : 'Recording could not start. The project was not changed.')
    }
  }

  const stop = async () => {
    const recorder = recorderRef.current
    const source = recording
    if (!recorder || !source) return
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve()
      recorder.stop()
    })
    stopTracks()
    setRecording(null)
    try {
      const blob = await writeRecordingChunks(`rec_${startedAt.current}`, chunksRef.current)
      const asset = await importMediaBlob(blob, recordingFileName(source, startedAt.current), 'video')
      addRecordedMedia(asset, true)
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'The recording could not be saved.')
    }
  }

  return (
    <div className="screen-recorder" data-testid="screen-recorder">
      {recording ? (
        <button type="button" className="btn btn-primary" data-testid="stop-recording" onClick={() => void stop()}>
          Stop recording
        </button>
      ) : (
        <>
          <button type="button" className="btn" data-testid="record-screen" onClick={() => void start('screen')}>Record screen</button>
          <button type="button" className="btn" data-testid="record-camera" onClick={() => void start('camera')}>Record camera</button>
          <button type="button" className="btn btn-quiet" data-testid="record-both" onClick={() => void start('screen-camera')}>Screen + camera</button>
        </>
      )}
    </div>
  )
}
