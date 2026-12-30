import { useEffect, useRef, useState } from 'react'
import { formatDuration } from '../lib/time'
import { useProjectStore } from '../store/projectStore'
import type { MediaAsset } from '../types'

export function SourceMonitor({ asset, onClose }: { asset: MediaAsset; onClose: () => void }) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null)
  const [time, setTime] = useState(0)
  const sourceIn = useProjectStore((state) => (state.sourceAssetId === asset.id ? state.sourceIn : 0))
  const sourceOut = useProjectStore((state) => (state.sourceAssetId === asset.id ? state.sourceOut : asset.duration))
  const setSourceMarks = useProjectStore((state) => state.setSourceMarks)
  const addAssetToTimeline = useProjectStore((state) => state.addAssetToTimeline)
  const marked = Math.max(0, (sourceOut ?? asset.duration) - sourceIn)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'i' || event.key === 'I') {
        event.preventDefault()
        const nextIn = time
        const nextOut = sourceOut ?? asset.duration
        if (nextIn < nextOut) setSourceMarks(asset.id, nextIn, nextOut)
      }
      if (event.key === 'o' || event.key === 'O') {
        event.preventDefault()
        if (time > sourceIn) setSourceMarks(asset.id, sourceIn, time)
      }
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [asset.duration, asset.id, onClose, setSourceMarks, sourceIn, sourceOut, time])

  return (
    <div className="source-monitor" data-testid="source-monitor" role="dialog" aria-label={`Preview ${asset.name}`}>
      <div className="source-monitor-head">
        <strong>{asset.name}</strong>
        <button type="button" className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      {asset.kind === 'image' ? (
        <img src={asset.objectUrl} alt="" />
      ) : asset.kind === 'audio' ? (
        <audio
          ref={(node) => { mediaRef.current = node }}
          src={asset.objectUrl}
          controls
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        />
      ) : (
        <video
          ref={(node) => { mediaRef.current = node }}
          src={asset.objectUrl}
          controls
          playsInline
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        />
      )}
      <p>
        In {formatDuration(sourceIn)} · Out {formatDuration(sourceOut ?? asset.duration)} · Marked {formatDuration(marked)}
      </p>
      <div className="source-monitor-actions">
        <button type="button" className="btn" onClick={() => setSourceMarks(asset.id, time, sourceOut ?? asset.duration)}>Mark in</button>
        <button type="button" className="btn" onClick={() => setSourceMarks(asset.id, sourceIn, Math.max(time, sourceIn + 0.1))}>Mark out</button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            if (sourceIn >= (sourceOut ?? asset.duration)) return
            setSourceMarks(asset.id, sourceIn, sourceOut ?? asset.duration)
            addAssetToTimeline(asset.id)
            onClose()
          }}
        >
          Add marked range
        </button>
      </div>
    </div>
  )
}
