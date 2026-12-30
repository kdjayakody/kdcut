import { useEffect, useState } from 'react'
import { cachedFilmstrip, filmstripCount, loadFilmstrip, nearestFilmstripFrame, type FilmstripFrame } from '../lib/filmstrip'
import type { MediaAsset, TimelineClip } from '../types'

export function ClipFilmstrip({
  clip,
  asset,
  width,
}: {
  clip: TimelineClip
  asset: MediaAsset | undefined
  width: number
}) {
  const [frames, setFrames] = useState<FilmstripFrame[]>([])

  useEffect(() => {
    if (!asset || asset.kind !== 'video' || clip.kind !== 'video') return
    let cancelled = false
    const cached = cachedFilmstrip(asset.id)
    const timer = window.setTimeout(() => {
      if (cached) {
        if (!cancelled) setFrames(cached)
        return
      }
      void loadFilmstrip(asset.id, asset.objectUrl, asset.duration).then((next) => {
        if (!cancelled) setFrames(next)
      })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [asset, clip.kind])

  if (!asset || asset.kind !== 'video' || frames.length === 0 || width < 28) return null
  const count = filmstripCount(width)
  const thumbs = Array.from({ length: count }, (_, index) => {
    const sourceTime = clip.trimIn + ((clip.trimOut - clip.trimIn) * index) / Math.max(1, count - 1 || 1)
    return nearestFilmstripFrame(frames, sourceTime)
  })

  return (
    <span className="clip-filmstrip" aria-hidden="true">
      {thumbs.map((frame, index) => (
        frame ? <img key={`${frame.time}-${index}`} src={frame.url} alt="" /> : <span key={index} />
      ))}
    </span>
  )
}
