/* Web Push handlers for the Studdi PWA.
 * Loaded by the generated Workbox service worker via importScripts().
 * These run even when the app is closed, so server-sent reminders can appear
 * as native notifications on Android and on installed iOS PWAs (16.4+).
 */
self.addEventListener('push', (event) => {
  let payload = { title: 'Studdi', body: 'You have a new reminder.', tag: 'studdi-reminder', url: '/' }
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() }
    } catch {
      payload.body = event.data.text()
    }
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        // Let any open Studdi window record this push in the notification history.
        for (const client of windowClients) {
          client.postMessage({
            type: 'STUDDI_PUSH_LOG',
            entry: {
              id: payload.id,
              title: payload.title,
              body: payload.body,
              tag: payload.tag,
              url: payload.url,
              kind: payload.force ? 'test' : 'push',
            },
          })
        }
        // When Studdi is visible in the foreground, the in-app ReminderWatcher
        // already shows foreground reminders; skip to avoid duplicates.
        // Forced pushes (like the Settings test) always appear.
        const visible = windowClients.some(
          (client) => client.visibilityState === 'visible' && client.focused !== false,
        )
        if (visible && !payload.force) return undefined
        return self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: '/images/studdi favicon.png',
          badge: '/images/studdi favicon.png',
          tag: payload.tag || 'studdi-reminder',
          data: { url: payload.url || '/' },
        })
      })
      .catch(() =>
        self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: '/images/studdi favicon.png',
          tag: payload.tag || 'studdi-reminder',
          data: { url: payload.url || '/' },
        }),
      ),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/'

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            const focused = await client.focus()
            if (focused && 'navigate' in focused) await focused.navigate(target)
            return
          }
        }
        if (self.clients.openWindow) await self.clients.openWindow(target)
      }),
  )
})
