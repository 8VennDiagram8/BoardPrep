import { useEffect, useRef } from 'react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { readLocal, writeLocal } from '../lib/local'
import { syncBackgroundPush, watchPushSubscriptionChanges } from '../lib/push'
import { formatDateKey, isRepeatingTask, localDateKey, taskOccurrenceDates } from '../lib/utils'

interface FiredRecord {
  day: string
  keys: string[]
}

function notify(title: string, body: string, tag: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return
  try {
    new Notification(title, { body, tag, icon: '/icons/icon-192.png' })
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
 * study nudge and idle nudges, and keeps the device's Web Push subscription
 * synced so reminders also arrive when Studdi is closed.
 */
export function ReminderWatcher() {
  const { todos, events, settings } = useApp()
  const { user } = useAuth()
  const userId = user?.id ?? 'anonymous'
  const lastActivity = useRef(Date.now())
  const idleNotified = useRef(false)
  const firedRef = useRef<FiredRecord>({ day: '', keys: [] })

  useEffect(() => {
    const today = localDateKey(new Date().toISOString())
    const stored = readLocal<FiredRecord | null>(`reminders-fired:${userId}`, null)
    firedRef.current = stored && stored.day === today ? stored : { day: today, keys: [] }
    void syncBackgroundPush()
    return watchPushSubscriptionChanges()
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
        const windowMs = settings.taskLeadMinutes * 60_000
        const today = formatDateKey(new Date(now))
        for (const task of todos) {
          if (task.done) continue
          for (const date of taskDates(task, today)) {
            const at = scheduledAt(date, task.time)
            if (at === null) continue
            if (now >= at - windowMs && now <= at + 60_000 && markFired(`task:${task.id}:${date}:${task.time}`)) {
              notify('Task reminder', `${task.title} · ${task.time ? `due at ${task.time}` : 'due today'}`, `task-${task.id}`)
            }
          }
        }
      }

      if (settings.notifyEvents) {
        const windowMs = settings.eventLeadMinutes * 60_000
        for (const event of events) {
          const at = scheduledAt(event.date, event.time)
          if (at === null) continue
          if (now >= at - windowMs && now <= at + 60_000 && markFired(`event:${event.id}:${event.date}:${event.time}`)) {
            notify('Upcoming event', `${event.title} · ${event.time ? `at ${event.time}` : 'today'}`, `event-${event.id}`)
          }
        }
      }

      if (settings.notifyDailyStudy) {
        const [hour, minute] = settings.dailyStudyTime.split(':').map(Number)
        const target = new Date()
        target.setHours(hour || 0, minute || 0, 0, 0)
        const diff = now - target.getTime()
        if (diff >= 0 && diff < 60_000 && markFired('daily-study')) {
          notify('Time to study', 'A short, focused session today keeps your streak going.', 'daily-study')
        }
      }

      if (settings.notifyIdle) {
        const idleMs = settings.idleMinutes * 60_000
        if (now - lastActivity.current >= idleMs && !idleNotified.current) {
          idleNotified.current = true
          notify('Still there?', 'You’ve been idle for a while. A 10-minute review is a good restart.', 'idle-study')
        }
      }
    }

    const id = window.setInterval(tick, 30_000)
    tick()
    return () => window.clearInterval(id)
  }, [todos, events, settings, userId])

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
