import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element #root not found — ensure index.html contains <div id="root"></div>')
}

// Every release renames the page files, so a tab that was open during one asks for files that no
// longer exist. Load the new release once. If that doesn't help, the error page is shown.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'reloadedForNewReleaseAt'
  try {
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 30_000) return
    sessionStorage.setItem(key, String(Date.now()))
  } catch {
    return // Without storage there is no way to tell a first try from an endless loop.
  }
  event.preventDefault()
  window.location.reload()
})

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

async function clearLegacyServiceWorkerAndCaches() {
  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations()
      const unregisterResults = await Promise.allSettled(
        registrations.map((registration) => registration.unregister()),
      )
      unregisterResults.forEach((result, index) => {
        if (result.status === 'rejected') {
          console.warn('Failed to unregister service worker:', registrations[index]?.scope, result.reason)
        }
      })
    } catch (err) {
      console.warn('Failed to enumerate service worker registrations:', err)
    }
  }

  if ('caches' in window) {
    try {
      const names = await caches.keys()
      const deleteResults = await Promise.allSettled(names.map((name) => caches.delete(name)))
      deleteResults.forEach((result, index) => {
        if (result.status === 'rejected') {
          console.warn(`Failed to delete cache "${names[index]}":`, result.reason)
        } else if (result.value === false) {
          console.warn(`Cache "${names[index]}" was not found during deletion`)
        }
      })
    } catch (err) {
      console.warn('Failed to clear caches:', err)
    }
  }
}

void clearLegacyServiceWorkerAndCaches()
