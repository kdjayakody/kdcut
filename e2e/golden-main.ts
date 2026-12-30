import { composeTimelineFrame } from '../src/lib/composeFrame'
import { renderTimelineFrames } from '../src/lib/renderFrames'
import type { MediaAsset, TimelineClip, Track } from '../src/types'

const WIDTH = 320
const HEIGHT = 180

const TRACKS: Track[] = [
  { id: 'track_video', kind: 'video', name: 'V1' },
  { id: 'track_overlay', kind: 'video', name: 'V2' },
  { id: 'track_text', kind: 'text', name: 'T1' },
]

function clip(partial: Partial<TimelineClip> & Pick<TimelineClip, 'id' | 'trackId' | 'kind' | 'name'>): TimelineClip {
  return {
    start: 0,
    duration: 2,
    trimIn: 0,
    trimOut: 2,
    volume: 1,
    opacity: 1,
    ...partial,
  }
}

async function solidAsset(id: string, color: string): Promise<{ asset: MediaAsset; image: HTMLImageElement }> {
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 90
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  ctx.fillStyle = color
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('PNG encode failed'))), 'image/png')
  })
  const objectUrl = URL.createObjectURL(blob)
  const image = new Image()
  image.src = objectUrl
  await image.decode()
  return {
    image,
    asset: {
      id,
      name: `${id}.png`,
      kind: 'image',
      mimeType: 'image/png',
      duration: 2,
      width: 160,
      height: 90,
      objectUrl,
      size: blob.size,
    },
  }
}

export type GoldenScene = 'solid' | 'transform' | 'text' | 'fade' | 'overlap'

async function sceneState(name: GoldenScene, textShift = 0) {
  const red = await solidAsset('asset_red', '#dc2828')
  const blue = await solidAsset('asset_blue', '#2850dc')
  const images = new Map<string, CanvasImageSource>([
    [red.asset.id, red.image],
    [blue.asset.id, blue.image],
  ])
  const assets = [red.asset, blue.asset]
  let clips: TimelineClip[] = []
  let playhead = 0.5

  if (name === 'solid') {
    clips = [clip({ id: 'clip_red', trackId: 'track_video', kind: 'image', name: 'red', assetId: red.asset.id })]
  } else if (name === 'transform') {
    clips = [
      clip({
        id: 'clip_red',
        trackId: 'track_video',
        kind: 'image',
        name: 'red',
        assetId: red.asset.id,
        x: 0.35,
        y: 0.4,
        scale: 0.7,
        rotation: 18,
      }),
    ]
  } else if (name === 'text') {
    clips = [
      clip({ id: 'clip_red', trackId: 'track_video', kind: 'image', name: 'red', assetId: red.asset.id }),
      clip({
        id: 'clip_text',
        trackId: 'track_text',
        kind: 'text',
        name: 'Title',
        text: 'KDCut',
        fontSize: 42,
        color: '#ffffff',
        x: 0.5 + textShift / WIDTH,
        y: 0.82,
      }),
    ]
  } else if (name === 'fade') {
    clips = [
      clip({
        id: 'clip_red',
        trackId: 'track_video',
        kind: 'image',
        name: 'red',
        assetId: red.asset.id,
        fadeIn: 1,
      }),
    ]
    playhead = 0.5
  } else {
    clips = [
      clip({ id: 'clip_red', trackId: 'track_video', kind: 'image', name: 'red', assetId: red.asset.id }),
      clip({
        id: 'clip_blue',
        trackId: 'track_overlay',
        kind: 'image',
        name: 'blue',
        assetId: blue.asset.id,
        opacity: 0.55,
        x: 0.62,
        y: 0.45,
        scale: 0.6,
      }),
    ]
  }

  return { clips, assets, images, playhead }
}

async function drawPreview(name: GoldenScene, textShift = 0): Promise<string> {
  const canvas = document.querySelector('canvas')
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) throw new Error('Missing canvas')
  const state = await sceneState(name, textShift)
  composeTimelineFrame(ctx, state.clips, state.assets, state.playhead, WIDTH, HEIGHT, TRACKS, new Map(), state.images)
  return canvas.toDataURL('image/png')
}

async function drawExport(name: GoldenScene): Promise<string> {
  const state = await sceneState(name)
  let dataUrl = ''
  await renderTimelineFrames(
    {
      clips: state.clips,
      assets: state.assets,
      tracks: TRACKS,
      width: WIDTH,
      height: HEIGHT,
      startTime: state.playhead,
      duration: 1 / 30,
      frameRate: 30,
      volume: 1,
      muted: true,
    },
    (canvas) => {
      dataUrl = canvas.toDataURL('image/png')
    },
  )
  return dataUrl
}

declare global {
  interface Window {
    renderGoldenPreview: (name: GoldenScene, textShift?: number) => Promise<string>
    renderGoldenExport: (name: GoldenScene) => Promise<string>
  }
}

window.renderGoldenPreview = drawPreview
window.renderGoldenExport = drawExport
