/**
 * Cross-device real-time sync over Supabase Realtime.
 *
 * Postgres Changes keep every Supabase-backed table live between the web app and
 * the mobile PWA; Broadcast carries the few account preferences that live only
 * in localStorage (settings, selected textbooks, known flashcard marks).
 */
import { supabase } from './supabase'

export const SYNC_TABLES = [
  'programs',
  'subjects',
  'topics',
  'questions',
  'flashcards',
  'profiles',
  'attempts',
  'exam_dates',
  'todos',
  'events',
  'study_sessions',
  'study_targets',
  'notes',
  'feedback',
  'source_textbooks',
] as const

export type SyncTable = (typeof SYNC_TABLES)[number]

export type ClientStateKind = 'settings' | 'selected-textbooks' | 'known'

export interface RealtimeHandlers {
  onTableChange: (table: SyncTable) => void
  onClientState: (kind: ClientStateKind, value: unknown) => void
}

function channelName(userId: string): string {
  return `studdi-sync:${userId}`
}

function filterFor(table: SyncTable, userId: string): string | undefined {
  if (table === 'profiles') return `id=eq.${userId}`
  if (table === 'feedback') return undefined // Admin also sees other users' feedback (RLS enforced).
  if (table === 'programs' || table === 'subjects' || table === 'topics' || table === 'questions' || table === 'flashcards') {
    return undefined
  }
  return `user_id=eq.${userId}`
}

/** Subscribes to all database and preference changes for one signed-in account. */
export function subscribeAccountRealtime(userId: string, handlers: RealtimeHandlers): () => void {
  if (!supabase || !userId || userId === 'anonymous') return () => {}

  const client = supabase
  const channel = client.channel(channelName(userId))
  for (const table of SYNC_TABLES) {
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        ...(filterFor(table, userId) ? { filter: filterFor(table, userId) } : {}),
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as Record<string, unknown> | null | undefined
        const ownerKey = table === 'profiles' ? 'id' : 'user_id'
        if (filterFor(table, userId) && row && row[ownerKey] && row[ownerKey] !== userId) return
        handlers.onTableChange(table)
      },
    )
  }

  channel.on('broadcast', { event: 'client-state' }, ({ payload }) => {
    if (!payload || payload.userId !== userId) return
    handlers.onClientState(payload.kind as ClientStateKind, payload.value)
  })

  void channel.subscribe()
  return () => {
    void client.removeChannel(channel)
  }
}

/** Publishes a localStorage-only preference change to the user's other devices. */
export function publishClientState(userId: string, kind: ClientStateKind, value: unknown): void {
  if (!supabase || !userId || userId === 'anonymous') return
  const channel = supabase.channel(channelName(userId))
  void channel.send({
    type: 'broadcast',
    event: 'client-state',
    payload: { userId, kind, value, sentAt: Date.now() },
  })
}
