/* REELMATES service worker: instant repeat visits, plus club notifications. */
const ASSETS = 'reelmates-assets-v2'
const SHELL = 'reelmates-shell-v2'
const KEEP = new Set([ASSETS, SHELL])

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key.startsWith('reelmates-') && !KEEP.has(key)).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

const isStatic = (pathname) => pathname.startsWith('/assets/') || pathname.startsWith('/fonts/')

// Content-addressed files never change under the same name, so they can be
// served straight from disk. Pages stay network-first so a deploy lands on the
// next load and the cache is only used when the network is gone.
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (isStatic(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSETS)
        const hit = await cache.match(request)
        if (hit) return hit
        const response = await fetch(request)
        if (response.ok) cache.put(request, response.clone())
        return response
      })(),
    )
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL)
        try {
          const response = await fetch(request)
          if (response.ok) cache.put(request, response.clone())
          return response
        } catch {
          return (await cache.match(request)) || (await cache.match('/')) || Response.error()
        }
      })(),
    )
  }
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'REELMATES'
  const body = typeof data.body === 'string' ? data.body : 'There is new activity in your movie club.'
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/'
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      renotify: false,
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : '/'
  const target = new URL(path, self.location.origin).href
  event.waitUntil(
    (async () => {
      // Clicking a system notification should clear the matching in-app entry.
      try {
        await fetch('/api/notifications/read-link', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ link: path }),
        })
      } catch {
        /* opening the page still works if the read request fails */
      }
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clients) {
        if (new URL(client.url).origin !== self.location.origin) continue
        await client.focus()
        if ('navigate' in client) {
          try {
            await client.navigate(target)
          } catch {
            /* the app router still receives focus */
          }
        }
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
