import { Component, type ErrorInfo, type ReactNode } from 'react'
import { downloadProjectBackup } from '../lib/projectBackup'
import { useProjectStore } from '../store/projectStore'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
  details: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, details: '' }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({
      details: [error.stack ?? error.message, info.componentStack ?? ''].filter(Boolean).join('\n\n'),
    })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <ErrorFallback
        message={this.state.error.message}
        details={this.state.details || this.state.error.message}
      />
    )
  }
}

export function ErrorFallback({ message, details }: { message: string; details: string }) {
  return (
    <div className="recovery-screen" data-testid="recovery-screen" role="alert">
      <h1>KDCut hit a problem</h1>
      <p>The editor could not draw this screen. Your last autosave is still on this device.</p>
      <p className="hint">{message}</p>
      <div className="recovery-actions">
        <button type="button" className="btn btn-primary" data-testid="recovery-reload" onClick={() => window.location.reload()}>
          Reload editor
        </button>
        <button type="button" className="btn" data-testid="recovery-backup" onClick={() => downloadProjectBackup()}>
          Download project backup
        </button>
        <button
          type="button"
          className="btn"
          data-testid="recovery-new"
          onClick={() => {
            if (!window.confirm('Start a new empty project? Stored media will stay on this device.')) return
            void useProjectStore.getState().resetProjectKeepMedia().then(() => window.location.reload())
          }}
        >
          Start a new empty project
        </button>
      </div>
      <details className="recovery-details">
        <summary>Technical details</summary>
        <pre data-testid="recovery-details">{details}</pre>
        <button
          type="button"
          className="btn"
          onClick={() => void navigator.clipboard?.writeText(details).catch(() => undefined)}
        >
          Copy details
        </button>
      </details>
    </div>
  )
}
