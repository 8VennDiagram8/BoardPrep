/** Client-side notification history shown in the header notification dropdown. */
import { readLocal, writeLocal } from './local'

export type NotificationKind = 'task' | 'event' | 'daily' | 'idle' | 'test' | 'push'

export interface NotificationLogEntry {
  id: string
  title: string
  body: string
  tag: string
  url?: string
  kind: NotificationKind
  createdAt: string
  read: boolean
}

export type NewNotificationLog = Omit<NotificationLogEntry, 'id' | 'createdAt' | 'read'> & {
  /** Deterministic id shared with the server inbox (e.g. "<userId>:task:..."). */
  id?: string
  createdAt?: string
}

const MAX_ENTRIES = 100
const LOG_EVENT = 'studdi:notification-log'
const READ_AT_KEY = 'notification-log-read-at:'

function logKey(userId: string): string {
  return `notification-log:${userId}`
}

function readAtKey(userId: string): string {
  return READ_AT_KEY + userId
}

function emit(userId: string, entries: NotificationLogEntry[]): void {
  writeLocal(logKey(userId), entries)
  window.dispatchEvent(new CustomEvent(LOG_EVENT, { detail: entries }))
}

export function getNotificationLogs(userId: string): NotificationLogEntry[] {
  return readLocal<NotificationLogEntry[]>(logKey(userId), [])
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Appends a notification, deduplicating the same tag within two minutes. */
export function addNotificationLog(userId: string, entry: NewNotificationLog): NotificationLogEntry[] {
  const createdAt = entry.createdAt ?? new Date().toISOString()
  const readAt = readLocal<string | null>(readAtKey(userId), null)
  const item: NotificationLogEntry = {
    id: entry.id ?? `${entry.tag}:${createdAt}`,
    title: entry.title,
    body: entry.body,
    tag: entry.tag,
    url: entry.url,
    kind: entry.kind,
    createdAt,
    read: Boolean(readAt && createdAt <= readAt),
  }
  const current = getNotificationLogs(userId).filter(
    (existing) =>
      existing.id !== item.id &&
      !(
        existing.tag === entry.tag &&
        Math.abs(new Date(existing.createdAt).getTime() - new Date(createdAt).getTime()) < 120_000
      ),
  )
  const next = [item, ...current].slice(0, MAX_ENTRIES)
  emit(userId, next)
  void import('./push').then((push) =>
    push.syncNotificationLogToServer({
      id: item.id,
      title: item.title,
      body: item.body,
      tag: item.tag,
      url: item.url,
      kind: item.kind,
    }),
  )
  return next
}

export function markAllNotificationLogsRead(userId: string): NotificationLogEntry[] {
  const now = new Date().toISOString()
  writeLocal(readAtKey(userId), now)
  const next = getNotificationLogs(userId).map((item) => ({ ...item, read: true }))
  emit(userId, next)
  void import('./push').then((push) => push.markServerNotificationsRead())
  return next
}

export function markNotificationLogRead(userId: string, id: string): NotificationLogEntry[] {
  const next = getNotificationLogs(userId).map((item) => (item.id === id ? { ...item, read: true } : item))
  emit(userId, next)
  void import('./push').then((push) => push.markServerNotificationsRead([id]))
  return next
}

export function clearNotificationLogs(userId: string): NotificationLogEntry[] {
  writeLocal(readAtKey(userId), new Date().toISOString())
  emit(userId, [])
  void import('./push').then((push) => push.clearServerNotifications())
  return []
}

/** Merges push notifications received by the server (including while the app was closed). */
export function mergeNotificationLogs(userId: string, incoming: NotificationLogEntry[]): NotificationLogEntry[] {
  if (incoming.length === 0) return getNotificationLogs(userId)
  const readAt = readLocal<string | null>(readAtKey(userId), null)
  const byId = new Map(getNotificationLogs(userId).map((item) => [item.id, item]))
  for (const item of incoming) {
    const existing = byId.get(item.id)
    if (!existing) {
      byId.set(item.id, { ...item, read: item.read || Boolean(readAt && item.createdAt <= readAt) })
    } else if (!existing.read && item.read) {
      byId.set(item.id, { ...existing, read: true })
    }
  }
  const next = [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_ENTRIES)
  emit(userId, next)
  return next
}

export function subscribeNotificationLogs(
  userId: string,
  callback: (entries: NotificationLogEntry[]) => void,
): () => void {
  const suffix = `:${userId}`
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<NotificationLogEntry[]>).detail
    callback(Array.isArray(detail) ? detail : getNotificationLogs(userId))
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith('studdi:notification-log:') && event.key.endsWith(suffix)) {
      callback(getNotificationLogs(userId))
    }
  }
  window.addEventListener(LOG_EVENT, onCustom)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(LOG_EVENT, onCustom)
    window.removeEventListener('storage', onStorage)
  }
}
