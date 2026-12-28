/** Browser Web Push helpers for delivering reminders when the PWA is closed. */
import type { NotificationLogEntry } from './notifications'
import { supabase } from './supabase'

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  )
}

/** True when the app is installed as a standalone PWA (required for iOS Web Push). */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) output[i] = rawData.charCodeAt(i)
  return output
}

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

async function getVapidPublicKey(): Promise<string | null> {
  try {
    const response = await fetch('/api/push?action=config')
    if (!response.ok) return null
    const data = (await response.json()) as { publicKey?: string | null }
    return data.publicKey ?? null
  } catch {
    return null
  }
}

async function registerSubscription(
  subscription: PushSubscription,
  token: string,
): Promise<{ ok: boolean; reason?: string }> {
  const json = subscription.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, reason: 'This browser did not return a complete push subscription.' }
  }
  const response = await fetch('/api/push?action=subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      userAgent: navigator.userAgent,
    }),
  })
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    return { ok: false, reason: data.error || 'Could not register this device for push notifications.' }
  }
  return { ok: true }
}

/**
 * Requests notification permission (must run inside a user gesture on iOS),
 * subscribes this device with the browser push service and saves it server-side.
 */
export async function enableBackgroundPush(): Promise<{ ok: boolean; reason?: string }> {
  if (!isPushSupported()) {
    return { ok: false, reason: 'This browser does not support background push notifications.' }
  }
  if (!supabase) {
    return { ok: false, reason: 'Sign in with cloud sync to receive notifications while the app is closed.' }
  }

  // Call before any await so iOS Safari keeps the user-activation context.
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, reason: 'Notification permission was not granted.' }
  }

  const token = await getAccessToken()
  if (!token) return { ok: false, reason: 'Sign in to enable background notifications.' }

  const publicKey = await getVapidPublicKey()
  if (!publicKey) {
    return { ok: false, reason: 'Background push is not configured on the server yet.' }
  }

  try {
    const registration = await navigator.serviceWorker.ready
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      })
    }
    const result = await registerSubscription(subscription, token)
    if (result.ok) void triggerOwnDispatch(token)
    return result
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error
          ? error.message
          : 'Could not create a push subscription on this device.',
    }
  }
}

export async function disableBackgroundPush(): Promise<void> {
  if (!isPushSupported()) return
  const token = await getAccessToken()
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (token && subscription) {
    await fetch('/api/push?action=unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined)
  }
  await subscription?.unsubscribe().catch(() => false)
}

/** Sends an immediate test push to all of this account's subscribed devices. */
export async function sendTestPush(): Promise<{ ok: boolean; reason?: string }> {
  const token = await getAccessToken()
  if (!token) return { ok: false, reason: 'Sign in to test notifications.' }
  try {
    const response = await fetch('/api/push?action=test', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; reason?: string; error?: string }
    if (!response.ok || !data.ok) {
      return { ok: false, reason: data.reason || data.error || 'Could not send the test notification.' }
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'Could not reach the notification server.' }
  }
}

async function triggerOwnDispatch(token: string): Promise<void> {
  try {
    await fetch('/api/push?action=dispatch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    /* The scheduled server dispatch will still deliver due reminders. */
  }
}

/**
 * Silently keeps the device's server-side subscription in sync and flushes any
 * reminders that became due while the app was closed. Safe to call on startup.
 */
export async function syncBackgroundPush(): Promise<void> {
  if (!isPushSupported() || !supabase) return
  if (Notification.permission !== 'granted') return
  const token = await getAccessToken()
  if (!token) return

  try {
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    if (subscription) {
      const json = subscription.toJSON()
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await registerSubscription(subscription, token)
      }
    }
    await triggerOwnDispatch(token)
  } catch {
    /* Offline or restricted environment; retry on next launch. */
  }
}

/** Stores a foreground notification in the server inbox so unread ones can be pushed later. */
export async function syncNotificationLogToServer(entry: {
  id: string
  title: string
  body: string
  tag: string
  url?: string
  kind?: string
}): Promise<void> {
  const token = await getAccessToken()
  if (!token) return
  try {
    await fetch('/api/push?action=log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(entry),
    })
  } catch {
    /* Retry on next app open. */
  }
}

/** Marks inbox entries as read on the server so background pushes stop for them. */
export async function markServerNotificationsRead(ids?: string[]): Promise<void> {
  const token = await getAccessToken()
  if (!token) return
  try {
    await fetch('/api/push?action=read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(ids ? { ids } : {}),
    })
  } catch {
    /* Retry when the user next reads notifications. */
  }
}

/** Clears the server inbox for this account. */
export async function clearServerNotifications(): Promise<void> {
  const token = await getAccessToken()
  if (!token) return
  try {
    await fetch('/api/push?action=clear', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    /* Retry on next app open. */
  }
}

/** Loads push notifications delivered while the app was closed. */
export async function fetchPushLogs(): Promise<NotificationLogEntry[]> {
  const token = await getAccessToken()
  if (!token) return []
  try {
    const response = await fetch('/api/push?action=logs', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) return []
    const data = (await response.json()) as { entries?: NotificationLogEntry[] }
    return Array.isArray(data.entries) ? data.entries : []
  } catch {
    return []
  }
}

/** Real-time cross-device sync for the notification inbox (web/desktop/mobile). */
export function subscribeNotificationInbox(userId: string, onChange: () => void): () => void {
  if (!supabase || !userId || userId === 'anonymous') return () => {}
  const client = supabase
  const channel = client
    .channel(`studdi-notification-inbox:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notification_inbox', filter: `user_id=eq.${userId}` },
      () => onChange(),
    )
  void channel.subscribe()
  return () => {
    void client.removeChannel(channel)
  }
}

/** Re-registers the subscription if the browser push service rotates it. */
export function watchPushSubscriptionChanges(): () => void {
  if (!isPushSupported()) return () => undefined
  const onChange = () => void syncBackgroundPush()
  navigator.serviceWorker.addEventListener('pushsubscriptionchange', onChange)
  return () => navigator.serviceWorker.removeEventListener('pushsubscriptionchange', onChange)
}
