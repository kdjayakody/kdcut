import { applyFallbackCommand, queryFallback } from '../src/engine/fallback'
import { command, query } from '../src/engine/protocol'
import { exportTimeline } from '../src/lib/exportTimeline'
import { renderTimelineFrames } from '../src/lib/renderFrames'
import type { MediaAsset, TimelineClip, Track } from '../src/types'

const TRACKS: Track[] = [
  { id: 'track_video', kind: 'video', name: 'V1' },
  { id: 'track_text', kind: 'text', name: 'T1' },
  { id: 'track_audio', kind: 'audio', name: 'A1' },
]

function makeClip(index: number): TimelineClip {
  return {
    id: `clip_${index}`,
    trackId: 'track_video',
    assetId: 'asset_bench',
    kind: 'video',
    name: `clip_${index}`,
    start: index * 0.1,
    duration: 0.1,
    trimIn: 0,
    trimOut: 0.1,
    volume: 1,
    opacity: 1,
  }
}

async function timeMs(work: () => Promise<void> | void): Promise<number> {
  const start = performance.now()
  await work()
  return performance.now() - start
}

async function loadVideoAsset(): Promise<MediaAsset> {
  const response = await fetch('/e2e/fixtures/sample.webm')
  if (!response.ok) throw new Error('Could not load the generated WebM fixture')
  const blob = await response.blob()
  return {
    id: 'asset_bench',
    name: 'sample.webm',
    kind: 'video',
    mimeType: 'video/webm',
    duration: 1,
    width: 160,
    height: 90,
    objectUrl: URL.createObjectURL(blob),
    size: blob.size,
  }
}

let videoAsset: MediaAsset | null = null

async function asset(): Promise<MediaAsset> {
  videoAsset ??= await loadVideoAsset()
  return videoAsset
}

function videoClip(item: MediaAsset): TimelineClip {
  return {
    id: 'clip_seek',
    trackId: 'track_video',
    assetId: item.id,
    kind: 'video',
    name: 'bench',
    start: 0,
    duration: 1,
    trimIn: 0,
    trimOut: 1,
    volume: 0,
    opacity: 1,
  }
}

function timelineState() {
  return {
    clips: Array.from({ length: 1000 }, (_, index) => makeClip(index)),
    tracks: TRACKS,
    markers: [],
    playhead: 0,
  }
}

function runTimelineOnce(): void {
  let state = timelineState()
  for (let i = 0; i < 80_000; i += 1) {
    queryFallback(state, query({ type: 'ClipAtTime', time: (i % 1000) * 0.1 }))
  }
  for (let i = 0; i < 40; i += 1) {
    const result = applyFallbackCommand(
      state,
      command({ type: 'MoveClip', clipId: `clip_${i}`, start: i * 0.1 + 0.01 }),
    )
    if (!result.ok) throw new Error(result.error)
    state = result.timeline
  }
}

async function runTimelineBenchmark(): Promise<number> {
  const times: number[] = []
  for (let i = 0; i < 7; i += 1) {
    times.push(await timeMs(() => runTimelineOnce()))
  }
  return Math.min(...times)
}

async function runSeekBenchmark(): Promise<number> {
  const item = await asset()
  const times: number[] = []
  for (let i = 0; i < 5; i += 1) {
    times.push(
      await timeMs(async () => {
        await renderTimelineFrames(
          {
            clips: [videoClip(item)],
            assets: [item],
            tracks: TRACKS,
            width: 320,
            height: 180,
            startTime: 0,
            duration: 1,
            frameRate: 30,
            volume: 0,
            muted: true,
          },
          () => undefined,
        )
      }),
    )
  }
  return Math.min(...times)
}

async function runExportBenchmark(): Promise<number> {
  const item = await asset()
  const clips = [videoClip(item)]
  const times: number[] = []
  for (let i = 0; i < 3; i += 1) {
    times.push(
      await timeMs(async () => {
        const result = await exportTimeline({
          clips,
          assets: [item],
          tracks: TRACKS,
          width: 320,
          height: 180,
          duration: 1,
          frameRate: 30,
          volume: 0,
          muted: true,
          container: 'webm',
          onProgress: () => undefined,
        })
        if (result.blob.size <= 0) throw new Error('Export produced an empty file')
      }),
    )
  }
  return Math.min(...times)
}

declare global {
  interface Window {
    runKdcutBenchmarks: () => Promise<{ timelineMs: number; seekMs: number; exportMs: number }>
    warmKdcutBenchmarks: () => Promise<void>
  }
}

window.warmKdcutBenchmarks = async () => {
  const spinUntil = performance.now() + 400
  while (performance.now() < spinUntil) {
    /* Let the CPU settle before measuring. */
  }
  await asset()
  for (let i = 0; i < 3; i += 1) {
    runTimelineOnce()
    await runSeekBenchmark()
    await runExportBenchmark()
  }
}

window.runKdcutBenchmarks = async () => {
  const collector = (globalThis as { gc?: () => void }).gc
  collector?.()
  const timelineMs = await runTimelineBenchmark()
  collector?.()
  const seekMs = await runSeekBenchmark()
  collector?.()
  const exportMs = await runExportBenchmark()
  return { timelineMs, seekMs, exportMs }
}
