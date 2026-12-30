import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startServiceWorker } from './lib/pwaUpdate'
import './index.css'
import App from './App.tsx'

startServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
