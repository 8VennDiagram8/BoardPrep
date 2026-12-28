import type { TaskRepeat, TaskRepeatDay } from './types.ts'

const TASK_REPEAT_DAY_KEYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
type TaskRepeatDayKey = (typeof TASK_REPEAT_DAY_KEYS)[number]

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

export function percent(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 100)
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${secs.toString().padStart(2, '0')}s`
  return `${secs}s`
}

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

/** Local "YYYY-MM-DD" key for an ISO timestamp (avoids UTC day shifts). */
export function localDateKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Sort scheduled items from nearest to farthest date, then by time of day. */
export function compareSchedule(a: { date: string; time: string }, b: { date: string; time: string }): number {
  return a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
}

/** Format a stored "HH:mm" time, or "Anytime" when empty. Honors 24-hour preference. */
export function formatTime(value: string, use24Hour = false): string {
  if (!value) return 'Anytime'
  const [hourText, minuteText = '00'] = value.split(':')
  const hour = Number(hourText)
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return value
  if (use24Hour) return `${String(hour).padStart(2, '0')}:${minuteText}`
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const hour12 = hour % 12 || 12
  return `${hour12}:${minuteText} ${suffix}`
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso))
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function shuffle<T>(items: readonly T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function pickRandom<T>(items: readonly T[], count: number): T[] {
  return shuffle(items).slice(0, count)
}

export function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** Formats a Date as a "YYYY-MM-DD" local date key. */
export function formatDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Adds a number of days to a "YYYY-MM-DD" key.
 */
function addDaysToKey(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00`)
  date.setDate(date.getDate() + days)
  return formatDateKey(date)
}

/**
 * Returns the date a task should display for weekly repetition: the earliest
 * selected weekday on or after the task's start date.
 */
export function effectiveTaskDate(task: {
  repeat: TaskRepeat
  repeatDays?: TaskRepeatDay[]
  date: string
}): string {
  if (task.repeat !== 'weekly' || !task.repeatDays || task.repeatDays.length === 0) {
    return task.date
  }
  const start = new Date(`${task.date}T00:00:00`)
  const startDay = start.getDay()
  let minOffset: number = TASK_REPEAT_DAY_KEYS.length
  for (const day of task.repeatDays) {
    const target = TASK_REPEAT_DAY_KEYS.indexOf(day as TaskRepeatDayKey)
    if (target === -1) continue
    const offset = (target - startDay + TASK_REPEAT_DAY_KEYS.length) % TASK_REPEAT_DAY_KEYS.length
    if (offset < minOffset) minOffset = offset
  }
  if (minOffset >= TASK_REPEAT_DAY_KEYS.length) return task.date
  const result = new Date(start.getTime() + minOffset * 86400000)
  return formatDateKey(result)
}

/**
 * Returns all occurrence dates for a task up to (and including) `to`.
 * Used to expand recurring tasks (e.g. weekly with selected weekdays)
 * into the individual calendar dates they cover.
 */
export function taskOccurrenceDates(task: {
  repeat: TaskRepeat
  repeatDays?: TaskRepeatDay[]
  date: string
  endDate?: string | null
  done?: boolean
  seriesId?: string | null
}, to: string): string[] {
  const start = task.date
  const end = task.endDate && task.endDate < to ? task.endDate : to
  // A completed occurrence is a single historical instance, not a live series.
  if (task.done && task.seriesId) {
    return start <= to ? [start] : []
  }
  if (start > end) return []

  if (task.repeat === 'none') {
    return start <= end ? [start] : []
  }

  // Weekly with no selected days is treated as a one-off anchor.
  if (task.repeat === 'weekly' && (!task.repeatDays || task.repeatDays.length === 0)) {
    return start <= end ? [start] : []
  }

  const startDate = new Date(`${start}T00:00:00`)
  const endDate = new Date(`${end}T00:00:00`)
  const dayCount = Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1
  const result: string[] = []

  for (let offset = 0; offset < dayCount; offset++) {
    const current = new Date(startDate.getTime() + offset * 86400000)
    if (task.repeat === 'weekly') {
      const weekday = TASK_REPEAT_DAY_KEYS[current.getDay()]
      if (!task.repeatDays || !task.repeatDays.includes(weekday as TaskRepeatDayKey)) continue
      result.push(formatDateKey(current))
    } else if (task.repeat === 'daily') {
      // every day
      result.push(formatDateKey(current))
    } else if (task.repeat === 'monthly') {
      // same day each month
      if (current.getDate() !== startDate.getDate()) continue
      result.push(formatDateKey(current))
    } else if (task.repeat === 'yearly') {
      // same month and day each year
      if (current.getMonth() !== startDate.getMonth() || current.getDate() !== startDate.getDate()) continue
      result.push(formatDateKey(current))
    }
  }

  return result
}

/**
 * Returns true when a task repeats (daily, weekly, monthly or yearly).
 * Weekly tasks additionally require at least one selected repeat day.
 */
export function isRepeatingTask(task: {
  repeat: TaskRepeat
  repeatDays?: TaskRepeatDay[]
}): boolean {
  if (task.repeat === 'none') return false
  if (task.repeat === 'weekly' && (!task.repeatDays || task.repeatDays.length === 0)) return false
  return true
}

/**
 * Returns the date a task card should display. For repeating tasks, the card
 * stays in the pending list even when the task is marked done; its date advances
 * to the next repetition after completion.
 */
export function taskDisplayDate(task: {
  repeat: TaskRepeat
  repeatDays?: TaskRepeatDay[]
  date: string
  done?: boolean
  seriesId?: string | null
  endDate?: string | null
}): string {
  // Completed historical occurrence: show the date it was completed on.
  if (task.done && task.seriesId) return task.date
  if (task.repeat === 'none') {
    return task.date
  }

  // Weekly tasks: the start date is only a starting point. The display date
  // is the earliest of the selected weekdays on or after it.
  if (task.repeat === 'weekly' && task.repeatDays && task.repeatDays.length > 0) {
    const first = effectiveTaskDate(task)
    if (!task.done) return first
    // task is done: advance to the next occurrence after the first one
    const horizon = addDaysToKey(task.date, 365)
    const dates = taskOccurrenceDates(task, horizon)
    const next = dates.find((d) => d > first)
    return next ?? first
  }

  const horizon = addDaysToKey(task.date, 365)
  const dates = taskOccurrenceDates(task, horizon)
  if (dates.length === 0) return task.date

  if (!task.done) return dates[0]

  // task is done: return the next occurrence after the first one
  const nextIdx = dates.findIndex((d) => d > task.date)
  if (nextIdx >= 0) return dates[nextIdx]
  // wrap around: return the second date in the list
  return dates[1] ?? dates[0]
}

/** Returns the next occurrence date after `afterDate` for a repeating task, or null if none (past end). */
export function nextOccurrenceDate(task: {
  repeat: TaskRepeat
  repeatDays?: TaskRepeatDay[]
  date: string
  endDate?: string | null
}, afterDate: string): string | null {
  if (task.repeat === 'none') return null
  const end = task.endDate ?? addDaysToKey(afterDate, 730)
  const horizon = end > afterDate ? end : afterDate
  const dates = taskOccurrenceDates({ ...task, done: false, seriesId: null }, horizon)
  const next = dates.find((d) => d > afterDate)
  return next ?? null
}

/** A stable key for grouping a repeating task/occurrence into a deck. */
export function taskSeriesKey(task: { id: string; seriesId?: string | null }): string {
  return task.seriesId ?? task.id
}