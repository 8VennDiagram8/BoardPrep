import { useEffect, useMemo, useRef } from 'react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { readLocal, writeLocal } from '../lib/local'
import { addNotificationLog, mergeNotificationLogs, type NotificationKind } from '../lib/notifications'
import {
  fetchPushLogs,
  subscribeNotificationInbox,
  syncBackgroundPush,
  watchPushSubscriptionChanges,
} from '../lib/push'
import { formatDateKey, isRepeatingTask, localDateKey, taskOccurrenceDates } from '../lib/utils'

interface FiredRecord {
  day: string
  keys: string[]
}

function notify(
  title: string,
  body: string,
  tag: string,
  kind: NotificationKind,
  userId: string,
  id: string,
  url?: string,
): void {
  // Always record in the in-app inbox (shows bell red dot/count when app is open).
  addNotificationLog(userId, { id, title, body, tag, kind, url })
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return
  try {
    new Notification(title, { body, tag, icon: '/images/studdi favicon.png' })
  } catch {
    /* Some browsers only allow notifications from a service worker. */
  }
}

function scheduledAt(date: string, time: string): number | null {
  if (!date) return null
  return new Date(`${date}T${time || '09:00'}:00`).getTime()
}

/**
 * Fires foreground browser notifications for task/event reminders, the daily
 * study nudge and idle nudges, logs all foreground and push notifications, and
 * keeps the device's Web Push subscription synced for closed-app delivery.
 */
export function ReminderWatcher() {
  const { todos, events, settings, attempts, catalog } = useApp()
  const { user } = useAuth()
  const userId = user?.id ?? 'anonymous'
  const lastActivity = useRef(Date.now())
  const idleNotified = useRef(false)
  const firedRef = useRef<FiredRecord>({ day: '', keys: [] })

  // Topics with the lowest accuracy are the "areas needing attention" in study reminders.
  const focusHint = useMemo(() => {
    const topicByQuestion = new Map(catalog.questions.map((question) => [question.id, question.topicId]))
    const stats = new Map<string, { correct: number; answered: number }>()
    for (const attempt of attempts) {
      for (const answer of attempt.answers) {
        const topicId = topicByQuestion.get(answer.questionId)
        if (!topicId) continue
        const stat = stats.get(topicId) ?? { correct: 0, answered: 0 }
        stat.answered += 1
        if (answer.correct) stat.correct += 1
        stats.set(topicId, stat)
      }
    }
    const weak = [...stats.entries()]
      .map(([topicId, stat]) => ({
        topic: catalog.topics.find((item) => item.id === topicId),
        accuracy: Math.round((stat.correct / stat.answered) * 100),
      }))
      .filter((item): item is { topic: (typeof catalog.topics)[number]; accuracy: number } => Boolean(item.topic))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 2)
    if (weak.length === 0) {
      return {
        body: 'A short, focused session today keeps your streak going.',
        url: undefined as string | undefined,
      }
    }
    return {
      body: `A short, focused session today keeps your streak going. Needs attention: ${weak
        .map((item) => `${item.topic.name} (${item.accuracy}%)`)
        .join(', ')}.`,
      url: `/practice?program=${weak[0].topic.programId}&topic=${weak[0].topic.id}`,
    }
  }, [attempts, catalog.questions, catalog.topics])

  useEffect(() => {
    const today = localDateKey(new Date().toISOString())
    const stored = readLocal<FiredRecord | null>(`reminders-fired:${userId}`, null)
    firedRef.current = stored && stored.day === today ? stored : { day: today, keys: [] }

    const refreshLogs = () => {
      void fetchPushLogs().then((entries) => mergeNotificationLogs(userId, entries)).catch(() => undefined)
    }

    void syncBackgroundPush()
    refreshLogs()

    const unsubscribeInbox = subscribeNotificationInbox(userId, refreshLogs)
    const unsubscribePush = watchPushSubscriptionChanges()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshLogs()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    return () => {
      unsubscribeInbox()
      unsubscribePush()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [userId])

  // Capture push notifications delivered while the app is open.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        entry?: { id?: string; title: string; body: string; tag: string; url?: string; kind?: NotificationKind }
      }
      if (data?.type !== 'STUDDI_PUSH_LOG' || !data.entry) return
      addNotificationLog(userId, {
        id: data.entry.id,
        title: data.entry.title,
        body: data.entry.body,
        tag: data.entry.tag,
        url: data.entry.url,
        kind: data.entry.kind ?? 'push',
      })
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [userId])

  useEffect(() => {
    function taskDates(task: (typeof todos)[number], today: string): string[] {
      const from = new Date(`${today}T00:00:00`)
      from.setDate(from.getDate() - 1)
      const to = new Date(`${today}T00:00:00`)
      to.setDate(to.getDate() + 2)
      const fromKey = formatDateKey(from)
      const toKey = formatDateKey(to)
      if (isRepeatingTask(task)) {
        return taskOccurrenceDates({ ...task, done: false, seriesId: null }, toKey)
          .filter((date) => date >= fromKey && date <= toKey)
      }
      return task.date >= fromKey && task.date <= toKey ? [task.date] : []
    }

    function markFired(key: string): boolean {
      const today = localDateKey(new Date().toISOString())
      const record = firedRef.current
      if (record.day !== today) {
        firedRef.current = { day: today, keys: [] }
      }
      if (firedRef.current.keys.includes(key)) return false
      firedRef.current = { ...firedRef.current, keys: [...firedRef.current.keys, key].slice(-300) }
      writeLocal(`reminders-fired:${userId}`, firedRef.current)
      return true
    }

    function tick() {
      if (typeof window === 'undefined' || !('Notification' in window)) return
      if (Notification.permission !== 'granted') return
      const now = Date.now()

      if (settings.notifyTasks) {
        const lead = settings.taskLeadMinutes
        const windowMs = lead * 60_000
        const today = formatDateKey(new Date(now))
        for (const task of todos) {
          if (task.done) continue
          for (const date of taskDates(task, today)) {
            const at = scheduledAt(date, task.time)
            if (at === null) continue
            const key = `task:${task.id}:${date}:${task.time || 'anytime'}:${lead}`
            if (now >= at - windowMs && now <= at + 60_000 && markFired(key)) {
              notify(
                'Task reminder',
                `${task.title} ? ${task.time ? `due at ${task.time}` : 'due today'}`,
                `studdi-task-${task.id}`,
                'task',
                userId,
                `${userId}:${key}`,
                '/organize',
              )
            }
          }
        }
      }

      if (settings.notifyEvents) {
        const lead = settings.eventLeadMinutes
        const windowMs = lead * 60_000
        for (const event of events) {
          const at = scheduledAt(event.date, event.time)
          if (at === null) continue
          const key = `event:${event.id}:${event.date}:${event.time || 'anytime'}:${lead}`
          if (now >= at - windowMs && now <= at + 60_000 && markFired(key)) {
            notify(
              'Upcoming event',
              `${event.title} ? ${event.time ? `at ${event.time}` : 'today'}`,
              `studdi-event-${event.id}`,
              'event',
              userId,
              `${userId}:${key}`,
              '/organize',
            )
          }
        }
      }

      if (settings.notifyDailyStudy) {
        const [hour, minute] = settings.dailyStudyTime.split(':').map(Number)
        const target = new Date()
        target.setHours(hour || 0, minute || 0, 0, 0)
        const diff = now - target.getTime()
        const today = localDateKey(new Date(now).toISOString())
        const key = `daily-study:${today}:${settings.dailyStudyTime}`
        if (diff >= 0 && diff < 60_000 && markFired(key)) {
          notify(
            'Time to study',
            focusHint.body,
            'studdi-daily-study',
            'daily',
            userId,
            `${userId}:${key}`,
            focusHint.url ?? '/',
          )
        }
      }

      if (settings.notifyIdle) {
        const idleMs = settings.idleMinutes * 60_000
        if (now - lastActivity.current >= idleMs && !idleNotified.current) {
          idleNotified.current = true
          const today = localDateKey(new Date(now).toISOString())
          const key = `idle:${today}`
          notify(
            'Still there?',
            `You?ve been idle for a while. ${focusHint.body}`,
            'studdi-idle-study',
            'idle',
            userId,
            `${userId}:${key}`,
            focusHint.url ?? '/',
          )
        }
      }
    }

    const id = window.setInterval(tick, 30_000)
    tick()
    return () => window.clearInterval(id)
  }, [todos, events, settings, userId, focusHint])

  useEffect(() => {
    function onActivity() {
      lastActivity.current = Date.now()
      idleNotified.current = false
    }
    const windowEvents: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll']
    for (const event of windowEvents) window.addEventListener(event, onActivity, { passive: true })
    document.addEventListener('visibilitychange', onActivity)
    return () => {
      for (const event of windowEvents) window.removeEventListener(event, onActivity)
      document.removeEventListener('visibilitychange', onActivity)
    }
  }, [])

  return null
}
