self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return
  event.respondWith((async () => {
    const form = await event.request.formData()
    const cache = await caches.open('kdcut-share')
    const files = form.getAll('media')
    let index = 0
    for (const file of files) {
      if (!(file instanceof File)) continue
      await cache.put(`/share-target/${index}-${file.name}`, new Response(file, { headers: { 'Content-Type': file.type } }))
      index += 1
    }
    return Response.redirect('./?share-target=1', 303)
  })())
})
