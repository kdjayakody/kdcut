import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startServiceWorker } from './lib/pwaUpdate'
import { ensureCrossOriginIsolation } from './lib/crossOriginIsolation'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useProjectStore } from './store/projectStore'

void ensureCrossOriginIsolation()
startServiceWorker()

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : 'Something went wrong'
  if (/VideoDecoder|decode\(|key frame is required|Aborted due to reset/i.test(reason)) {
    event.preventDefault()
    return
  }
  useProjectStore.getState().setStatusMessage(reason)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
