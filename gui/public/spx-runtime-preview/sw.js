const scope = new URL(self.registration.scope)

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return

  // local-runtime.ts stores /spx-runtime-preview/<id>/<path> in the builder-spx-runtime-<id> cache.
  const id = url.pathname.slice(scope.pathname.length).split('/')[0]
  if (id === '') return

  event.respondWith(
    caches
      .match(request, { cacheName: 'builder-spx-runtime-' + id, ignoreSearch: true })
      .then((response) => response ?? new Response('Runtime file not found', { status: 404 }))
  )
})
