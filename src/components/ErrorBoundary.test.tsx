import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ErrorFallback } from './ErrorBoundary'

describe('ErrorFallback', () => {
  it('shows recovery actions instead of a blank page', () => {
    const html = renderToStaticMarkup(
      <ErrorFallback message="Unexpected clip value" details="stack trace" />,
    )
    expect(html).toContain('data-testid="recovery-screen"')
    expect(html).toContain('Reload editor')
    expect(html).toContain('Download project backup')
    expect(html).toContain('Start a new empty project')
    expect(html).toContain('Technical details')
    expect(html).toContain('stack trace')
  })
})
