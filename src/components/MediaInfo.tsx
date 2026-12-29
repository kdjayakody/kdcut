import { Fragment, useEffect, useRef, useState } from 'react'
import { buildMediaInfo, copyMediaInfo, type CopyStatus } from '../lib/mediaInfo'
import type { MediaAsset } from '../types'
import { Icon } from './Icon'

export function MediaInfo({ asset }: { asset: MediaAsset }) {
  const [status, setStatus] = useState<CopyStatus>('idle')
  const rows = buildMediaInfo(asset)
  const resetTimer = useRef<number | undefined>(undefined)
  const copyRequest = useRef(0)

  useEffect(() => () => {
    copyRequest.current += 1
    window.clearTimeout(resetTimer.current)
  }, [])

  const onCopy = async () => {
    const request = ++copyRequest.current
    const next = await copyMediaInfo(asset)
    // Ignore a result from an older click or an inspector that has been replaced.
    if (request !== copyRequest.current) return

    window.clearTimeout(resetTimer.current)
    resetTimer.current = undefined
    setStatus(next)
    if (next === 'copied') {
      resetTimer.current = window.setTimeout(() => {
        resetTimer.current = undefined
        setStatus('idle')
      }, 2000)
    }
  }

  return (
    <section className="group" data-testid="media-info">
      <h3>Media info</h3>
      <dl className="summary media-info">
        {rows.map((row) => (
          <Fragment key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </Fragment>
        ))}
      </dl>
      <button type="button" className="btn" data-testid="copy-media-info" onClick={onCopy}>
        <Icon name="copy" />
        {status === 'copied' ? 'Copied' : 'Copy details'}
      </button>
      <p className="hint" role="status" aria-live="polite">
        {status === 'failed' ? 'Copy failed. Select the details and copy them by hand.' : ''}
      </p>
    </section>
  )
}
