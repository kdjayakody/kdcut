import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { fitMediaName, nameParts } from '../lib/mediaName'

export function MediaName({ name }: { name: string }) {
  const container = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLSpanElement>(null)
  const [display, setDisplay] = useState(name)

  useLayoutEffect(() => {
    const box = container.current
    const ruler = measure.current
    if (!box || !ruler) return
    let lastWidth = -1
    const update = () => {
      const width = box.getBoundingClientRect().width
      if (!width || width === lastWidth) return
      lastWidth = width
      const lineHeight = parseFloat(getComputedStyle(ruler).lineHeight)
      const fits = (candidate: string) => {
        const parts = nameParts(candidate)
        ruler.replaceChildren(...parts.flatMap((part, index) => index === parts.length - 1
          ? [document.createTextNode(part)]
          : [document.createTextNode(part), document.createElement('wbr')]))
        return ruler.getBoundingClientRect().height <= 2 * lineHeight + 0.5
      }
      setDisplay(fitMediaName(name, fits))
      ruler.replaceChildren()
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [name])

  const parts = nameParts(display)
  return (
    <div className="asset-name" title={name} ref={container}>
      <span className="sr-only">{name}</span>
      <span className="asset-name-display" aria-hidden="true">
        {parts.map((part, index) => (
          <Fragment key={index}>{part}{index < parts.length - 1 && <wbr />}</Fragment>
        ))}
      </span>
      <span className="asset-name-measure" aria-hidden="true" ref={measure} />
    </div>
  )
}
