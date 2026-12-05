import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './diary3d.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing root element')

// Register on first load so the app is installable before someone opts into
// browser alerts. Enabling alerts later reuses the same registration.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
