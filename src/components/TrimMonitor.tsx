import { useState } from 'react'
import { parseFrameDelta, trimMonitorFrames } from '../lib/trimMonitor'
import { formatTimecode } from '../lib/time'
import { useProjectStore } from '../store/projectStore'

export function TrimMonitor() {
  const tool = useProjectStore((state) => state.tool)
  const ripple = useProjectStore((state) => state.ripple)
  const trimMode = useProjectStore((state) => state.trimMode)
  const clips = useProjectStore((state) => state.clips)
  const selectedClipId = useProjectStore((state) => state.selectedClipId)
  const playhead = useProjectStore((state) => state.playhead)
  const frameRate = useProjectStore((state) => state.frameRate)
  const numericTrim = useProjectStore((state) => state.numericTrim)
  const statusMessage = useProjectStore((state) => state.statusMessage)
  const [draft, setDraft] = useState('+1')
  const activeTool = tool === 'slip' || tool === 'slide' || tool === 'roll' ? tool : ripple || trimMode ? 'ripple' : null
  if (!activeTool && !trimMode) return null
  const frames = trimMonitorFrames({
    tool: activeTool ?? 'ripple',
    clips,
    selectedClipId,
    playhead,
    frameRate,
  })
  return (
    <div className="trim-monitor" data-testid="trim-monitor">
      <strong>Trim monitor</strong>
      {frames ? (
        <p>
          Out {formatTimecode(frames.leftSource, frameRate)} · In {formatTimecode(frames.rightSource, frameRate)} · {frames.offsetFrames} frames
        </p>
      ) : (
        <p>Select a clip or move to a cut.</p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const delta = parseFrameDelta(draft)
          if (delta == null) return
          numericTrim(delta)
        }}
      >
        <label htmlFor="trim-frames">
          Frames
          <input
            id="trim-frames"
            name="trim-frames"
            data-testid="trim-frames"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button type="submit" className="btn" data-testid="apply-numeric-trim">Apply</button>
        <button type="button" className="btn btn-quiet" onClick={() => numericTrim(-1)}>-1</button>
        <button type="button" className="btn btn-quiet" onClick={() => numericTrim(1)}>+1</button>
      </form>
      {statusMessage && /trim|source|locked|limit/i.test(statusMessage) ? <p className="hint">{statusMessage}</p> : null}
    </div>
  )
}
