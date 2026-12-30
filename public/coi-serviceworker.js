/* Cross-origin isolation shim for GitHub Pages and offline use.
   Adds COOP/COEP on same-origin responses so SharedArrayBuffer can be used. */
self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.status === 0) return response
        const headers = new Headers(response.headers)
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
        headers.set('Cross-Origin-Opener-Policy', 'same-origin')
        headers.set('Cross-Origin-Resource-Policy', 'same-origin')
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        })
      })
      .catch(() => caches.match(request).then((cached) => cached || Response.error())),
  )
})
