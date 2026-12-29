import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MediaName } from './MediaName'

describe('MediaName', () => {
  it('retains the full name in the tooltip and screen reader text', () => {
    const name = 'sample-demo.webm'
    const html = renderToStaticMarkup(<MediaName name={name} />)
    expect(html).toContain(`title="${name}"`)
    expect(html).toContain(`<span class="sr-only">${name}</span>`)
    expect(html).toContain('aria-hidden="true">sample-<wbr/>demo.<wbr/>webm')
  })
})
