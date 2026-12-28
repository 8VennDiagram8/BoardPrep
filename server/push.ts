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
  title: string
  body: string
  tag: string
  url: string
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
      due.push({
        key: `daily-study:${local.date}:${settings.dailyStudyTime}`,
        payload: {
          title: 'Time to study',
          body: 'A short, focused session today keeps your streak going.',
          tag: 'studdi-daily-study',
          url: '/',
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
    })
    for (const item of due) {
      candidates.push({ ...item, user_id: userId, subscriptions: userSubs })
    }
  }
  if (candidates.length === 0) return { sent: 0, skipped: 0, errors: 0 }

  // Atomically claim keys via the log primary key so overlapping cron runs
  // never deliver the same reminder twice.
  const claimed: typeof candidates = []
  for (const candidate of candidates) {
    const { error } = await admin
      .from('push_notification_log')
      .upsert({ key: `${candidate.user_id}:${candidate.key}`, user_id: candidate.user_id }, {
        onConflict: 'key',
        ignoreDuplicates: true,
      })
    if (!error) claimed.push(candidate)
  }

  const results = await Promise.all(
    claimed.flatMap((item) => item.subscriptions.map((sub) => deliver(sub, item.payload))),
  )
  const sent = results.filter((result) => result === 'sent').length
  const errors = results.filter((result) => result === 'error').length
  const gone = results.filter((result) => result === 'gone').length

  // Keep the dedupe log bounded.
  const cutoff = new Date(at.getTime() - 7 * DAY_MS).toISOString()
  await admin.from('push_notification_log').delete().lt('sent_at', cutoff)

  return { sent, skipped: candidates.length - claimed.length + gone, errors }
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
    title: 'Studdi notifications are on',
    body: 'You’ll receive task, event and study reminders even when the app is closed.',
    tag: 'studdi-test',
    url: '/',
  }
  const results = await Promise.all(subs.map((sub) => deliver(sub, payload)))
  return {
    sent: results.filter((result) => result === 'sent').length,
    errors: results.filter((result) => result === 'error').length,
  }
}
