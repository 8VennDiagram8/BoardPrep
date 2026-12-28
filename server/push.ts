import { sendNotification, setVapidDetails } from 'web-push'
import { DEFAULT_SETTINGS, type StudySettings, type TaskRepeat, type TaskRepeatDay } from '../src/lib/types.ts'
import { taskOccurrenceDates } from '../src/lib/utils.ts'
import { createPushAdminClient, getPushServerEnv, isPushConfigured } from './pushAdmin.ts'

export interface PushSubscriptionRow {
  endpoint: string
  user_id: string
  p256dh: string
  auth: string
  timezone: string
  user_agent: string
}

export interface PushPayload {
  /** Stable inbox/log id so foreground and server state stay in sync. */
  id?: string
  title: string
  body: string
  tag: string
  url: string
  /** Always show, even when Studdi is open in the foreground (e.g. test pushes). */
  force?: boolean
}

interface PushTodoRow {
  id: string
  user_id: string
  title: string
  task_date: string
  task_time: string
  done: boolean
  repeat: TaskRepeat
  repeat_days: TaskRepeatDay[] | null
  end_date: string | null
  series_id: string | null
}

interface PushEventRow {
  id: string
  user_id: string
  title: string
  event_date: string
  event_time: string
}

const DAY_MS = 86_400_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
/** Grace window after the scheduled time so schedulers running every 1–5 min never miss a reminder. */
const AFTER_WINDOW_MINUTES = 5
/** Re-notify still-unread log entries at most once an hour, up to 3 pushes total. */
const UNREAD_REMINDER_MS = 60 * 60_000
const MAX_UNREAD_PUSHES = 3

export interface NotificationInboxRow {
  id: string
  user_id: string
  title: string
  body: string
  tag: string
  url: string | null
  kind: string
  created_at: string
  read_at: string | null
  pushed_at: string | null
  push_count: number
}

function kindFromTag(tag: string): string {
  if (tag.startsWith('studdi-task-')) return 'task'
  if (tag.startsWith('studdi-event-')) return 'event'
  if (tag === 'studdi-daily-study') return 'daily'
  if (tag === 'studdi-idle-study') return 'idle'
  return 'reminder'
}

function addDays(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS)
}

function hhmmToMinutes(value: string, fallback = '09:00'): number {
  const [hour, minute] = (value || fallback).split(':').map(Number)
  return (hour || 0) * 60 + (minute || 0)
}

/** Local calendar date, local HH:mm and weekday for a user's IANA time zone. */
export function localDateTimeParts(at: Date, timeZone: string): {
  date: string
  time: string
  minutes: number
  weekday: TaskRepeatDay
} {
  const safeZone = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone })
      return timeZone
    } catch {
      return 'UTC'
    }
  })()
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(at)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const hour = Number(get('hour')) || 0
  const minute = Number(get('minute')) || 0
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
    weekday: (WEEKDAYS as readonly string[]).includes(get('weekday'))
      ? (get('weekday') as TaskRepeatDay)
      : 'Sun',
  }
}

function configureVapid(): boolean {
  const env = getPushServerEnv()
  if (!env.vapidPublicKey || !env.vapidPrivateKey) return false
  setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey)
  return true
}

/** Computes reminders that are due right now in the subscriber's local time. */
export function computeDueReminders(input: {
  at: Date
  timeZone: string
  settings: Partial<StudySettings> | null
  todos: PushTodoRow[]
  events: PushEventRow[]
  focusHint?: { body: string; url?: string }
}): Array<{ key: string; payload: PushPayload }> {
  const { at, timeZone } = input
  const settings: StudySettings = { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) }
  const local = localDateTimeParts(at, timeZone)
  const due: Array<{ key: string; payload: PushPayload }> = []

  // Task reminders, including repeating occurrences near today.
  if (settings.notifyTasks) {
    const lead = Math.max(0, Math.min(1440, Number(settings.taskLeadMinutes) || 30))
    for (const task of input.todos) {
      if (task.done) continue
      const windowEnd = addDays(local.date, 2)
      const dates = taskOccurrenceDates(
        {
          repeat: task.repeat ?? 'none',
          repeatDays: task.repeat_days ?? undefined,
          date: task.task_date,
          endDate: task.end_date,
          done: false,
          seriesId: null,
        },
        windowEnd,
      )
      for (const occurrence of dates) {
        if (occurrence < addDays(local.date, -1) || occurrence > addDays(local.date, 1)) continue
        const dayOffset = daysBetween(local.date, occurrence)
        const scheduledMinutes = dayOffset * 1440 + hhmmToMinutes(task.task_time)
        const delta = local.minutes - scheduledMinutes
        if (delta < -lead || delta > AFTER_WINDOW_MINUTES) continue
        const timeLabel = task.task_time ? `due at ${task.task_time}` : 'due today'
        due.push({
          key: `task:${task.id}:${occurrence}:${task.task_time || 'anytime'}:${lead}`,
          payload: {
            title: 'Task reminder',
            body: `${task.title} · ${timeLabel}`,
            tag: `studdi-task-${task.id}`,
            url: '/organize',
          },
        })
      }
    }
  }

  // Event & activity reminders.
  if (settings.notifyEvents) {
    const lead = Math.max(0, Math.min(1440, Number(settings.eventLeadMinutes) || 60))
    for (const event of input.events) {
      if (event.event_date < addDays(local.date, -1) || event.event_date > addDays(local.date, 1)) continue
      const dayOffset = daysBetween(local.date, event.event_date)
      const scheduledMinutes = dayOffset * 1440 + hhmmToMinutes(event.event_time)
      const delta = local.minutes - scheduledMinutes
      if (delta < -lead || delta > AFTER_WINDOW_MINUTES) continue
      const timeLabel = event.event_time ? `at ${event.event_time}` : 'today'
      due.push({
        key: `event:${event.id}:${event.event_date}:${event.event_time || 'anytime'}:${lead}`,
        payload: {
          title: 'Upcoming event',
          body: `${event.title} · ${timeLabel}`,
          tag: `studdi-event-${event.id}`,
          url: '/organize',
        },
      })
    }
  }

  // Daily study nudge.
  if (settings.notifyDailyStudy) {
    const target = hhmmToMinutes(settings.dailyStudyTime || '06:00', '06:00')
    if (local.minutes >= target && local.minutes <= target + AFTER_WINDOW_MINUTES) {
      const hint = input.focusHint ?? { body: 'A short, focused session today keeps your streak going.' }
      due.push({
        key: `daily-study:${local.date}:${settings.dailyStudyTime}`,
        payload: {
          title: 'Time to study',
          body: hint.body,
          tag: 'studdi-daily-study',
          url: hint.url ?? '/',
        },
      })
    }
  }

  return due
}

async function deliver(subscription: PushSubscriptionRow, payload: PushPayload): Promise<'sent' | 'gone' | 'error'> {
  try {
    await sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(payload),
      { TTL: 12 * 60 * 60 },
    )
    return 'sent'
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) {
      const admin = createPushAdminClient()
      if (admin) await admin.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint)
      return 'gone'
    }
    console.error('[studdi:push] delivery failed', status, error instanceof Error ? error.message : error)
    return 'error'
  }
}

/** Finds the topics with the lowest mastery to call out in study reminders. */
async function computeFocusHints(
  admin: NonNullable<ReturnType<typeof createPushAdminClient>>,
  userIds: string[],
): Promise<Map<string, { body: string; url?: string }>> {
  const hints = new Map<string, { body: string; url?: string }>()
  const [{ data: attempts }, { data: questions }, { data: topics }] = await Promise.all([
    admin.from('attempts').select('user_id,answers').in('user_id', userIds).order('completed_at', { ascending: false }).limit(500),
    admin.from('questions').select('id,topic_id'),
    admin.from('topics').select('id,name,program_id'),
  ])
  const questionTopic = new Map<string, string>(
    ((questions ?? []) as Array<{ id: string; topic_id: string }>).map((row) => [row.id, row.topic_id]),
  )
  const topicById = new Map(
    ((topics ?? []) as Array<{ id: string; name: string; program_id: string }>).map((row) => [row.id, row]),
  )
  for (const userId of userIds) {
    const stats = new Map<string, { correct: number; answered: number }>()
    for (const attempt of (attempts ?? []) as Array<{ user_id: string; answers: unknown }>) {
      if (attempt.user_id !== userId || !Array.isArray(attempt.answers)) continue
      for (const answer of attempt.answers as Array<{ questionId?: string; correct?: boolean }>) {
        const topicId = answer?.questionId ? questionTopic.get(answer.questionId) : undefined
        if (!topicId) continue
        const stat = stats.get(topicId) ?? { correct: 0, answered: 0 }
        stat.answered += 1
        if (answer.correct) stat.correct += 1
        stats.set(topicId, stat)
      }
    }
    const weak = [...stats.entries()]
      .map(([topicId, stat]) => ({ topic: topicById.get(topicId), accuracy: Math.round((stat.correct / stat.answered) * 100) }))
      .filter((item): item is { topic: { id: string; name: string; program_id: string }; accuracy: number } => Boolean(item.topic))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 2)
    if (weak.length > 0) {
      hints.set(userId, {
        body: `A short, focused session today keeps your streak going. Needs attention: ${weak
          .map((item) => `${item.topic.name} (${item.accuracy}%)`)
          .join(', ')}.`,
        url: `/practice?program=${weak[0].topic.program_id}&topic=${weak[0].topic.id}`,
      })
    }
  }
  return hints
}

/**
 * Runs one dispatch pass: reads all subscribers, computes due reminders in each
 * user's own time zone, deduplicates via push_notification_log and sends Web Push.
 * Safe to call every minute from Vercel Cron or the Vite dev server.
 */
export async function dispatchDuePushNotifications(
  at = new Date(),
  userIds?: string[],
): Promise<{
  sent: number
  skipped: number
  errors: number
  reason?: string
}> {
  if (!isPushConfigured() || !configureVapid()) {
    return { sent: 0, skipped: 0, errors: 0, reason: 'Web Push is not configured on the server.' }
  }
  const admin = createPushAdminClient()
  if (!admin) return { sent: 0, skipped: 0, errors: 0, reason: 'Supabase service role is not configured.' }

  const { data: allSubs } = await admin.from('push_subscriptions').select('*')
  const subs = userIds
    ? ((allSubs ?? []) as PushSubscriptionRow[]).filter((row) => userIds.includes(row.user_id))
    : ((allSubs ?? []) as PushSubscriptionRow[])
  if (subs.length === 0) return { sent: 0, skipped: 0, errors: 0, reason: 'No push subscribers yet.' }

  const targetUserIds = [...new Set(subs.map((row) => row.user_id))]
  const [{ data: events }, { data: profiles }, { data: todos }] = await Promise.all([
    admin.from('events').select('id,user_id,title,event_date,event_time').in('user_id', targetUserIds),
    admin.from('profiles').select('id,settings').in('id', targetUserIds),
    admin.from('todos')
      .select('id,user_id,title,task_date,task_time,done,repeat,repeat_days,end_date,series_id')
      .eq('done', false)
      .in('user_id', targetUserIds),
  ])

  const settingsByUser = new Map<string, Partial<StudySettings>>(
    ((profiles ?? []) as Array<{ id: string; settings: Partial<StudySettings> | null }>).map((row) => [
      row.id,
      row.settings ?? {},
    ]),
  )
  const todosByUser = new Map<string, PushTodoRow[]>()
  for (const row of (todos ?? []) as PushTodoRow[]) {
    const list = todosByUser.get(row.user_id) ?? []
    list.push(row)
    todosByUser.set(row.user_id, list)
  }
  const eventsByUser = new Map<string, PushEventRow[]>()
  for (const row of (events ?? []) as PushEventRow[]) {
    const list = eventsByUser.get(row.user_id) ?? []
    list.push(row)
    eventsByUser.set(row.user_id, list)
  }

  const dailyStudyUsers = targetUserIds.filter((userId) => {
    const settings = settingsByUser.get(userId)
    return (settings?.notifyDailyStudy ?? DEFAULT_SETTINGS.notifyDailyStudy) && (settings?.dailyStudyTime || DEFAULT_SETTINGS.dailyStudyTime)
  })
  const focusHints = dailyStudyUsers.length > 0
    ? await computeFocusHints(admin, dailyStudyUsers)
    : new Map<string, { body: string; url?: string }>()

  // Compute due notifications once per account (multiple devices share them).
  const candidates: Array<{ key: string; user_id: string; payload: PushPayload; subscriptions: PushSubscriptionRow[] }> = []
  for (const userId of targetUserIds) {
    const userSubs = subs.filter((row) => row.user_id === userId)
    const due = computeDueReminders({
      at,
      timeZone: userSubs[0]?.timezone || 'UTC',
      settings: settingsByUser.get(userId) ?? null,
      todos: todosByUser.get(userId) ?? [],
      events: eventsByUser.get(userId) ?? [],
      focusHint: focusHints.get(userId),
    })
    for (const item of due) {
      candidates.push({ ...item, user_id: userId, subscriptions: userSubs })
    }
  }
  // Create a new inbox log for every due trigger (idempotent on id).
  let created = 0
  for (const candidate of candidates) {
    const { error } = await admin.from('notification_inbox').upsert({
      id: `${candidate.user_id}:${candidate.key}`,
      user_id: candidate.user_id,
      title: candidate.payload.title,
      body: candidate.payload.body,
      tag: candidate.payload.tag,
      url: candidate.payload.url,
      kind: kindFromTag(candidate.payload.tag),
    }, { onConflict: 'id', ignoreDuplicates: true })
    if (!error) created += 1
  }

  // Push for new log entries and for entries that are still unread.
  const { data: unreadRows } = await admin
    .from('notification_inbox')
    .select('*')
    .in('user_id', targetUserIds)
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(200)

  const nowMs = at.getTime()
  const queue = ((unreadRows ?? []) as NotificationInboxRow[]).filter((row) => {
    if (row.push_count >= MAX_UNREAD_PUSHES) return false
    if (!row.pushed_at) return true
    return nowMs - new Date(row.pushed_at).getTime() >= UNREAD_REMINDER_MS
  })
  if (queue.length === 0) return { sent: 0, skipped: 0, errors: 0 }

  const results = await Promise.all(
    queue.flatMap((row) =>
      subs
        .filter((sub) => sub.user_id === row.user_id)
        .map((sub) => deliver(sub, {
          id: row.id,
          title: row.title,
          body: row.body,
          tag: row.tag,
          url: row.url ?? '/',
        })),
    ),
  )
  const sent = results.filter((result) => result === 'sent').length
  const errors = results.filter((result) => result === 'error').length
  const gone = results.filter((result) => result === 'gone').length

  let offset = 0
  for (const row of queue) {
    const count = subs.filter((sub) => sub.user_id === row.user_id).length
    const delivered = results.slice(offset, offset + count).some((result) => result === 'sent')
    offset += count
    if (delivered) {
      await admin.from('notification_inbox').update({
        pushed_at: at.toISOString(),
        push_count: row.push_count + 1,
      }).eq('id', row.id)
    }
  }

  return { sent, skipped: created - queue.length + gone, errors }
}

/** Sends an immediate test notification to every device of one account. */
export async function sendTestPush(userId: string): Promise<{ sent: number; errors: number; reason?: string }> {
  if (!isPushConfigured() || !configureVapid()) {
    return { sent: 0, errors: 0, reason: 'Web Push is not configured on the server.' }
  }
  const admin = createPushAdminClient()
  if (!admin) return { sent: 0, errors: 0, reason: 'Supabase service role is not configured.' }
  const { data } = await admin.from('push_subscriptions').select('*').eq('user_id', userId)
  const subs = (data ?? []) as PushSubscriptionRow[]
  if (subs.length === 0) return { sent: 0, errors: 0, reason: 'No active push subscription for this device.' }
  const payload: PushPayload = {
    id: `${userId}:test:${Date.now()}`,
    title: 'Studdi notifications are on',
    body: 'You’ll receive task, event and study reminders even when the app is closed.',
    tag: 'studdi-test',
    url: '/',
    force: true,
  }
  const results = await Promise.all(subs.map((sub) => deliver(sub, payload)))
  const sent = results.filter((result) => result === 'sent').length
  const errors = results.filter((result) => result === 'error').length
  return {
    sent,
    errors,
    reason: sent === 0 && errors === 0
      ? 'No active push subscription found on the server. Turn background push off and on again.'
      : undefined,
  }
}

/** Recent notification inbox entries for the signed-in account's bell dropdown. */
export async function getPushLogs(userId: string): Promise<Array<{
  id: string
  title: string
  body: string
  tag: string
  url?: string
  kind: string
  createdAt: string
  read: boolean
}>> {
  const admin = createPushAdminClient()
  if (!admin) return []
  const { data } = await admin
    .from('notification_inbox')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100)
  return ((data ?? []) as NotificationInboxRow[]).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    tag: row.tag,
    url: row.url ?? undefined,
    kind: row.kind,
    createdAt: row.created_at,
    read: Boolean(row.read_at),
  }))
}

/** Records a foreground notification in the server inbox so it can be pushed if still unread. */
export async function saveInboxLog(userId: string, entry: {
  id: string
  title: string
  body: string
  tag: string
  url?: string
  kind: string
}): Promise<void> {
  const admin = createPushAdminClient()
  if (!admin) return
  await admin.from('notification_inbox').upsert({
    id: entry.id,
    user_id: userId,
    title: entry.title,
    body: entry.body,
    tag: entry.tag,
    url: entry.url ?? null,
    kind: entry.kind,
  }, { onConflict: 'id', ignoreDuplicates: true })
}

/** Marks inbox entries as read so background pushes stop for them. */
export async function markInboxRead(userId: string, ids?: string[]): Promise<void> {
  const admin = createPushAdminClient()
  if (!admin) return
  let query = admin.from('notification_inbox')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null)
  if (ids?.length) query = query.in('id', ids)
  await query
}

/** Removes all inbox entries for an account. */
export async function clearInbox(userId: string): Promise<void> {
  const admin = createPushAdminClient()
  if (!admin) return
  await admin.from('notification_inbox').delete().eq('user_id', userId)
}
