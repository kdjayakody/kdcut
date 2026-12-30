import { useState } from 'react'
import { fillerRanges, mergeRanges, pauseRanges } from '../lib/transcript'
import { useProjectStore } from '../store/projectStore'

export function TranscriptPanel() {
  const transcript = useProjectStore((state) => state.transcript)
  const rippleDeleteRange = useProjectStore((state) => state.rippleDeleteRange)
  const setPlayhead = useProjectStore((state) => state.setPlayhead)
  const [selected, setSelected] = useState<number[]>([])
  const [pauseLimit, setPauseLimit] = useState(0.6)
  const words = transcript?.words ?? []
  const picked = selected.map((index) => words[index]).filter(Boolean)
  const selectedRange = picked.length === 0 ? null : {
    start: Math.min(...picked.map((word) => word.start)),
    end: Math.max(...picked.map((word) => word.end)),
  }

  if (!transcript) {
    return <p className="hint">Generate captions to edit the video from its transcript.</p>
  }

  return (
    <section className="transcript-panel" data-testid="transcript-panel">
      <h3>Transcript</h3>
      <div className="transcript-words">
        {words.map((word, index) => (
          <button
            key={`${word.start}-${index}`}
            type="button"
            className={`transcript-word ${selected.includes(index) ? 'selected' : ''}`}
            onClick={() => {
              setSelected((current) => current.includes(index) ? current.filter((item) => item !== index) : [...current, index])
              setPlayhead(word.start)
            }}
          >
            {word.text}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn"
        disabled={!selectedRange}
        onClick={() => {
          if (!selectedRange) return
          rippleDeleteRange(selectedRange.start, selectedRange.end)
          setSelected([])
        }}
      >
        Delete selected words
      </button>
      <button
        type="button"
        className="btn"
        onClick={() => {
          for (const range of mergeRanges(fillerRanges(words)).reverse()) {
            rippleDeleteRange(range.start, range.end)
          }
        }}
      >
        Remove filler words
      </button>
      <label className="field">
        Remove pauses longer than
        <input type="number" min={0.2} step={0.1} value={pauseLimit} onChange={(event) => setPauseLimit(Number(event.target.value))} />
      </label>
      <button
        type="button"
        className="btn"
        onClick={() => {
          for (const range of mergeRanges(pauseRanges(words, pauseLimit)).reverse()) {
            rippleDeleteRange(range.start, range.end)
          }
        }}
      >
        Remove long pauses
      </button>
    </section>
  )
}
