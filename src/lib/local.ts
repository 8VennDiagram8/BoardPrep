/** Thin, typed wrapper around localStorage that degrades safely when storage is blocked. */

const PREFIX = 'studdi:'
/** Old key prefix, migrated on read so existing progress is preserved. */
const LEGACY_PREFIX = 'boardprep:'

function adoptLegacy(key: string): void {
  const legacyKey = LEGACY_PREFIX + key
  const legacy = window.localStorage.getItem(legacyKey)
  if (legacy === null) return
  if (window.localStorage.getItem(PREFIX + key) === null) {
    window.localStorage.setItem(PREFIX + key, legacy)
  }
  window.localStorage.removeItem(legacyKey)
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    adoptLegacy(key)
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeLocal<T>(key: string, value: T): boolean {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
    window.localStorage.removeItem(LEGACY_PREFIX + key)
    return true
  } catch {
    /* Storage may be unavailable in private browsing — the app still works in memory. */
    return false
  }
}

export function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key)
    window.localStorage.removeItem(LEGACY_PREFIX + key)
  } catch {
    /* no-op */
  }
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
