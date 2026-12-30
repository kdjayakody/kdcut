import { useRef, useState } from 'react'
import { detectSilenceRanges, mixToMono, DEFAULT_SILENCE_OPTIONS } from '../lib/silenceDetect'
import { detectSceneCuts } from '../lib/sceneDetect'
import { loadMediaBlob } from '../lib/idb'
import { useProjectStore } from '../store/projectStore'

export function SilencePanel() {
  const clip = useProjectStore((state) => state.clips.find((item) => item.id === state.selectedClipId) ?? null)
  const assets = useProjectStore((state) => state.assets)
  const applySilenceRemoval = useProjectStore((state) => state.applySilenceRemoval)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)
  const [threshold, setThreshold] = useState(DEFAULT_SILENCE_OPTIONS.threshold)
  const [minDuration, setMinDuration] = useState(DEFAULT_SILENCE_OPTIONS.minDuration)
  const [padding, setPadding] = useState(DEFAULT_SILENCE_OPTIONS.padding)
  const [ranges, setRanges] = useState<Array<{ start: number; end: number }>>([])
  if (!clip || (clip.kind !== 'video' && clip.kind !== 'audio') || !clip.assetId) return null
  return (
    <section className="group" data-testid="silence-panel">
      <h3>Remove silence</h3>
      <label className="field" htmlFor="silence-threshold">Threshold
        <input id="silence-threshold" name="silence-threshold" type="range" min={0.005} max={0.1} step={0.005} value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} />
      </label>
      <label className="field" htmlFor="silence-min">Minimum silence
        <input id="silence-min" name="silence-min" type="number" min={0.1} step={0.05} value={minDuration} onChange={(event) => setMinDuration(Number(event.target.value))} />
      </label>
      <label className="field" htmlFor="silence-pad">Padding
        <input id="silence-pad" name="silence-pad" type="number" min={0} step={0.01} value={padding} onChange={(event) => setPadding(Number(event.target.value))} />
      </label>
      <button
        type="button"
        className="btn"
        data-testid="detect-silence"
        onClick={() => {
          void (async () => {
            const asset = assets.find((item) => item.id === clip.assetId)
            if (!asset) return
            const stored = await loadMediaBlob(asset.id)
            const blob = stored?.blob
            if (!blob) return
            const ctx = new AudioContext()
            const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
            const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index))
            const mono = mixToMono(channels)
            const start = Math.floor(clip.trimIn * buffer.sampleRate)
            const end = Math.floor(clip.trimOut * buffer.sampleRate)
            setRanges(detectSilenceRanges(mono.subarray(start, end), buffer.sampleRate, { threshold, minDuration, padding }))
            await ctx.close()
          })().catch(() => setStatusMessage('Silence detection could not read this clip.'))
        }}
      >
        Detect silence
      </button>
      {ranges.length > 0 ? <p className="hint">{ranges.length} silent range{ranges.length === 1 ? '' : 's'} found</p> : null}
      <button type="button" className="btn btn-primary" data-testid="apply-silence" disabled={ranges.length === 0} onClick={() => applySilenceRemoval(clip.id, ranges)}>
        Remove silence
      </button>
    </section>
  )
}

export function ScenePanel() {
  const clip = useProjectStore((state) => state.clips.find((item) => item.id === state.selectedClipId) ?? null)
  const assets = useProjectStore((state) => state.assets)
  const applySceneSplits = useProjectStore((state) => state.applySceneSplits)
  const setStatusMessage = useProjectStore((state) => state.setStatusMessage)
  const [sensitivity, setSensitivity] = useState(0.55)
  const [cuts, setCuts] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const cancel = useRef(false)
  if (!clip || clip.kind !== 'video' || !clip.assetId) return null
  return (
    <section className="group" data-testid="scene-panel">
      <h3>Scene detection</h3>
      <label className="field" htmlFor="scene-sensitivity">Sensitivity
        <input id="scene-sensitivity" name="scene-sensitivity" type="range" min={0.1} max={0.9} step={0.05} value={sensitivity} onChange={(event) => setSensitivity(Number(event.target.value))} />
      </label>
      <button
        type="button"
        className="btn"
        data-testid="detect-scenes"
        disabled={busy}
        onClick={() => {
          cancel.current = false
          setBusy(true)
          void (async () => {
            const asset = assets.find((item) => item.id === clip.assetId)
            if (!asset) return
            const video = document.createElement('video')
            video.src = asset.objectUrl
            video.muted = true
            await video.play().catch(() => undefined)
            video.pause()
            const canvas = document.createElement('canvas')
            canvas.width = 64
            canvas.height = 36
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            const frames: Array<{ time: number; pixels: Uint8ClampedArray }> = []
            for (let time = clip.trimIn; time < clip.trimOut; time += 0.2) {
              if (cancel.current) break
              video.currentTime = time
              await new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }))
              ctx.drawImage(video, 0, 0, 64, 36)
              frames.push({ time: clip.start + (time - clip.trimIn) / (clip.speed ?? 1), pixels: ctx.getImageData(0, 0, 64, 36).data })
            }
            setCuts(detectSceneCuts(frames, sensitivity).map((cut) => cut.time))
          })().catch(() => setStatusMessage('Scene detection could not read this clip.')).finally(() => setBusy(false))
        }}
      >
        {busy ? 'Detecting…' : 'Detect scenes'}
      </button>
      <button type="button" className="btn btn-quiet" disabled={!busy} onClick={() => { cancel.current = true }}>Cancel</button>
      {cuts.length > 0 ? <p className="hint">{cuts.length} cut{cuts.length === 1 ? '' : 's'} found</p> : null}
      <button type="button" className="btn btn-primary" data-testid="apply-scenes" disabled={cuts.length === 0} onClick={() => applySceneSplits(clip.id, cuts)}>Split at cuts</button>
      <button type="button" className="btn" disabled={cuts.length === 0} onClick={() => applySceneSplits(clip.id, cuts, true)}>Add markers</button>
    </section>
  )
}
