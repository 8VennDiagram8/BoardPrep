import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListTodo,
  Plus,
  Timer,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DateChip } from '../components/DateChip'
import { FixedSlotList } from '../components/FixedSlotList'
import { TaskDeck } from '../components/TaskDeck'
import { TaskEventModal, type TaskEventFormValues } from '../components/TaskEventModal'
import { Badge, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import type { CalendarEvent, StudyTask } from '../lib/types'
import { cn, compareSchedule, formatDateKey, formatDuration, formatTime, isRepeatingTask, localDateKey, nextOccurrenceDate, percent, taskDisplayDate, taskOccurrenceDates, taskSeriesKey } from '../lib/utils'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function fromKey(key: string): Date {
  return new Date(`${key}T00:00:00`)
}

function shortDate(key: string): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(fromKey(key))
}

function monthLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(date)
}

type ModalMode = 'task' | 'event'

export function Organize() {
  const {
    todos,
    events,
    examDates,
    attempts,
    studySessions,
    catalog,
    addTodo,
    editTodo,
    toggleTodo,
    removeTodo,
    addEvent,
    editEvent,
    removeEvent,
    removeStudySession,
    availablePrograms,
    settings,
  } = useApp()

  const today = dateKey(new Date())
  const [selectedDate, setSelectedDate] = useState(today)
  const [viewDate, setViewDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [modal, setModal] = useState<ModalMode | null>(null)
  const [editing, setEditing] = useState<{ mode: ModalMode; item: StudyTask | CalendarEvent } | null>(null)
  const [dayPopupDate, setDayPopupDate] = useState<string | null>(null)
  const [showCompleted, setShowCompleted] = useState(false)
  const [showPastEvents, setShowPastEvents] = useState(false)
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(null)

  useEffect(() => {
    if (!highlightedEventId) return
    const timer = window.setTimeout(() => setHighlightedEventId(null), 4000)
    return () => window.clearTimeout(timer)
  }, [highlightedEventId])

  const monthEnd = useMemo(() => {
    const last = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0)
    return formatDateKey(last)
  }, [viewDate])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, typeof todos>()
    for (const task of todos) {
      for (const date of taskOccurrenceDates(task, monthEnd)) {
        const list = map.get(date) ?? []
        list.push(task)
        map.set(date, list)
      }
    }
    for (const list of map.values()) list.sort(compareSchedule)
    return map
  }, [todos, monthEnd])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, typeof events>()
    for (const event of events) {
      const list = map.get(event.date) ?? []
      list.push(event)
      map.set(event.date, list)
    }
    for (const list of map.values()) list.sort(compareSchedule)
    return map
  }, [events])

  const attemptsByDate = useMemo(() => {
    const map = new Map<string, typeof attempts>()
    for (const attempt of attempts) {
      const key = localDateKey(attempt.completedAt)
      const list = map.get(key) ?? []
      list.push(attempt)
      map.set(key, list)
    }
    return map
  }, [attempts])

  const studySessionsByDate = useMemo(() => {
    const map = new Map<string, typeof studySessions>()
    for (const session of studySessions) {
      const list = map.get(session.date) ?? []
      list.push(session)
      map.set(session.date, list)
    }
    return map
  }, [studySessions])

  const examsByDate = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const exam of examDates) {
      const key = exam.date.slice(0, 10)
      const list = map.get(key) ?? []
      list.push(catalog.programs.find((item) => item.id === exam.programId)?.code ?? 'Exam')
      map.set(key, list)
    }
    return map
  }, [examDates, catalog.programs])

  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear()
    const month = viewDate.getMonth()
    const firstWeekday = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: { key: string; day: number; currentMonth: boolean }[] = []

    for (let i = 0; i < firstWeekday; i += 1) {
      const date = new Date(year, month, 1 - (firstWeekday - i))
      cells.push({ key: dateKey(date), day: date.getDate(), currentMonth: false })
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = dateKey(new Date(year, month, day))
      cells.push({ key, day, currentMonth: true })
    }
    while (cells.length % 7 !== 0) {
      const date = new Date(year, month, daysInMonth + (cells.length - daysInMonth - firstWeekday + 1))
      cells.push({ key: dateKey(date), day: date.getDate(), currentMonth: false })
    }
    return cells
  }, [viewDate])

  const selectedTasks = tasksByDate.get(selectedDate) ?? []
  const selectedEvents = eventsByDate.get(selectedDate) ?? []
  const selectedExams = examsByDate.get(selectedDate) ?? []

  const pendingTasks = todos.filter((task) => !task.done)
  const completedTasks = todos.filter((task) => task.done)

  type PendingSlot =
    | { kind: 'single'; id: string; task: StudyTask; sortDate: string; sortTime: string }
    | { kind: 'deck'; id: string; tasks: StudyTask[]; sortDate: string; sortTime: string }

  function previewOccurrences(master: StudyTask, count: number): StudyTask[] {
    const out: StudyTask[] = []
    let cursor = taskDisplayDate(master)
    for (let i = 0; i < count; i += 1) {
      const next = nextOccurrenceDate(master, cursor)
      if (!next) break
      out.push({ ...master, id: `${master.id}-preview-${i}`, date: next, done: false, repeat: 'none', seriesId: master.seriesId ?? master.id })
      cursor = next
    }
    return out
  }

  const pendingSlots = useMemo(() => {
    const slots: PendingSlot[] = []
    const repeatingGroups = new Map<string, StudyTask[]>()
    for (const task of pendingTasks) {
      if (isRepeatingTask(task)) {
        const key = taskSeriesKey(task)
        const list = repeatingGroups.get(key) ?? []
        list.push(task)
        repeatingGroups.set(key, list)
      } else {
        slots.push({ kind: 'single', id: task.id, task, sortDate: task.date, sortTime: task.time })
      }
    }
    for (const [key, group] of repeatingGroups) {
      const sorted = [...group].sort((a, b) => compareSchedule({ date: taskDisplayDate(a), time: a.time }, { date: taskDisplayDate(b), time: b.time }))
      const master = sorted[0]
      const deckTasks = [master, ...previewOccurrences(master, 2)]
      slots.push({ kind: 'deck', id: `deck-${key}`, tasks: deckTasks, sortDate: taskDisplayDate(master), sortTime: master.time })
    }
    slots.sort((a, b) => compareSchedule({ date: a.sortDate, time: a.sortTime }, { date: b.sortDate, time: b.sortTime }))
    return slots
  }, [pendingTasks, settings.timeFormat24])

  type CompletedSlot =
    | { kind: 'single'; id: string; task: StudyTask }
    | { kind: 'deck'; id: string; tasks: StudyTask[] }

  const completedSlots = useMemo(() => {
    const slots: CompletedSlot[] = []
    const repeatingGroups = new Map<string, StudyTask[]>()
    for (const task of completedTasks) {
      // Group only real completed occurrences that belong to a series deck.
      if (task.seriesId) {
        const key = taskSeriesKey(task)
        const list = repeatingGroups.get(key) ?? []
        list.push(task)
        repeatingGroups.set(key, list)
      } else {
        slots.push({ kind: 'single', id: task.id, task })
      }
    }
    for (const [key, group] of repeatingGroups) {
      const sorted = [...group].sort((a, b) => compareSchedule({ date: taskDisplayDate(b), time: b.time }, { date: taskDisplayDate(a), time: a.time }))
      slots.push({ kind: 'deck', id: `deck-${key}`, tasks: sorted })
    }
    // keep stable-ish order: newest completed first by display date
    slots.sort((a, b) => {
      const da = a.kind === 'single' ? taskDisplayDate(a.task) : taskDisplayDate(a.tasks[0])
      const db = b.kind === 'single' ? taskDisplayDate(b.task) : taskDisplayDate(b.tasks[0])
      return db.localeCompare(da) || (a.kind === 'single' ? a.task.time : a.tasks[0].time).localeCompare(b.kind === 'single' ? b.task.time : b.tasks[0].time)
    })
    return slots
  }, [completedTasks])
  const sortedEvents = [...events].sort(compareSchedule)
  const upcomingEvents = sortedEvents.filter((event) => event.date >= today)
  const pastEvents = sortedEvents.filter((event) => event.date < today)

  function eventRow(event: (typeof events)[number]) {
    const isNew = event.id === highlightedEventId
    const isToday = event.date === today
    return (
      <div
        key={event.id}
        className={cn(
          'flex h-full items-center gap-3 rounded-xl border border-purple-200 bg-purple-50/50 p-2.5 transition dark:border-purple-800 dark:bg-purple-500/10',
          isToday && 'border-purple-500 ring-1 ring-purple-500/60',
          isNew && 'ring-2 ring-purple-500 ring-offset-2 ring-offset-surface',
        )}
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300">
          <CalendarPlus size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => openEditor('event', event)}
            className="block w-full text-left"
            title="View or edit details"
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <span className="truncate">{event.title}</span>
              {isNew && <Badge tone="brand" className="shrink-0">Added</Badge>}
            </p>
          </button>
          <div className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-muted">
            <span className="flex shrink-0 items-center gap-1 font-medium text-purple-600 dark:text-purple-400">
              <Clock3 size={11} /> {formatTime(event.time, settings.timeFormat24)}
            </span>
            {event.description && <span className="truncate">{event.description}</span>}
          </div>
        </div>
        <DateChip date={event.date} label={shortDate(event.date)} tone="event" isToday={isToday} />
        <button type="button" onClick={() => void removeEvent(event.id)} className="btn btn-ghost size-7 !px-0" title="Delete event">
          <Trash2 size={13} />
        </button>
      </div>
    )
  }

  async function handleAddEvent(input: { title: string; date: string; time: string; description: string }) {
    const created = await addEvent(input)
    jumpToDate(input.date)
    setHighlightedEventId(created.id)
    if (input.date < today) setShowPastEvents(true)
  }

  function shiftMonth(delta: number) {
    setViewDate((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1))
  }

  function taskRow(task: (typeof todos)[number]) {
    const displayDate = taskDisplayDate(task)
    const isToday = !task.done && displayDate === today
    // Only a task from an earlier day counts as overdue; today's tasks wait for the day to end.
    const isOverdue = !task.done && displayDate < today
    return (
      <div
        key={task.id}
        className={cn(
          'flex h-full items-center gap-3 rounded-xl border p-2.5',
          task.done
            ? 'border-line bg-surface-2 opacity-60'
            : isOverdue
              ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500/40 dark:bg-rose-500/10'
              : isToday
                ? 'border-brand-500 bg-brand-50/40 ring-1 ring-brand-500/50 dark:bg-brand-500/10'
                : 'border-line bg-surface',
        )}
      >
        <button
          type="button"
          onClick={() => void toggleTodo(task.id)}
          className={cn(
            'grid size-6 shrink-0 place-items-center rounded-lg border-2 transition shadow-sm',
            task.done
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-brand-500 bg-brand-50/70 text-transparent hover:border-brand-600 hover:bg-brand-100 dark:bg-brand-500/10',
          )}
          aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
        >
          <Check size={15} strokeWidth={3} className={cn(task.done ? 'opacity-100' : 'opacity-0')} />
        </button>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => openEditor('task', task)}
            className="block w-full text-left"
            title="View or edit details"
          >
            <p className={cn('truncate text-sm font-semibold', task.done && 'line-through')}>{task.title}</p>
          </button>
          <div className="mt-0.5 flex items-center gap-2 overflow-hidden text-[0.7rem] text-muted">
            {isOverdue ? (
              <span className="flex shrink-0 items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                <Clock3 size={11} /> Overdue
              </span>
            ) : (
              <span className="flex shrink-0 items-center gap-1 font-medium text-brand-600 dark:text-brand-400">
                <Clock3 size={11} /> {formatTime(task.time, settings.timeFormat24)}
              </span>
            )}
            {task.programId && <Badge tone="neutral" className="shrink-0">{catalog.programs.find((item) => item.id === task.programId)?.code}</Badge>}
            {task.notes && <span className="truncate">{task.notes}</span>}
          </div>
        </div>
        <DateChip date={task.date} label={shortDate(task.date)} tone="task" isToday={isToday} />
        <button type="button" onClick={() => void removeTodo(task.id)} className="btn btn-ghost size-7 !px-0" title="Delete task">
          <Trash2 size={13} />
        </button>
      </div>
    )
  }

  function jumpToDate(key: string, openPopup = false) {
    setSelectedDate(key)
    const date = fromKey(key)
    setViewDate(new Date(date.getFullYear(), date.getMonth(), 1))
    if (openPopup) setDayPopupDate(key)
  }

  function openEditor(mode: ModalMode, item: StudyTask | CalendarEvent) {
    setDayPopupDate(null)
    setEditing({ mode, item })
  }

  function handleEditSubmit(values: TaskEventFormValues) {
    if (!editing) return
    if (editing.mode === 'task' && 'done' in editing.item) {
      void editTodo({ ...editing.item, ...values })
      jumpToDate(values.date)
    } else if (editing.mode === 'event') {
      void editEvent({ ...(editing.item as CalendarEvent), title: values.title, date: values.date, time: values.time, description: values.notes })
      jumpToDate(values.date)
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Plan your review"
        title="Organize"
        description="Your calendar, tasks and activities in one place. Pick a date or add something new."
      />

      {/* Calendar on top */}
      <section className="card mb-6 p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="heading flex items-center gap-2 text-base">
            <CalendarDays size={18} className="text-brand-500" /> {monthLabel(viewDate)}
          </h2>
          <div className="flex items-center gap-1">
            <button type="button" className="btn btn-secondary size-8 !px-0" onClick={() => shiftMonth(-1)} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="btn btn-secondary !text-xs" onClick={() => { setViewDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); setSelectedDate(today) }}>
              Today
            </button>
            <button type="button" className="btn btn-secondary size-8 !px-0" onClick={() => shiftMonth(1)} aria-label="Next month">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((day) => (
            <div key={day} className="pb-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted">
              {day}
            </div>
          ))}
          {calendarDays.map((cell) => {
            const count = (tasksByDate.get(cell.key) ?? []).length
            const eventCount = (eventsByDate.get(cell.key) ?? []).length
            const sessionCount = (attemptsByDate.get(cell.key) ?? []).length
            const studyCount = (studySessionsByDate.get(cell.key) ?? []).length
            const examCount = (examsByDate.get(cell.key) ?? []).length
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => jumpToDate(cell.key, true)}
                className={cn(
                  'flex min-h-16 flex-col items-center gap-1 rounded-lg border p-1.5 text-left transition',
                  cell.key === selectedDate
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
                    : 'border-line bg-surface-2 hover:border-brand-300',
                  !cell.currentMonth && 'opacity-40',
                )}
              >
                <span className={cn(
                  'grid size-6 place-items-center rounded-full text-xs font-semibold',
                  cell.key === today ? 'bg-brand-600 text-white' : 'text-ink',
                )}>
                  {cell.day}
                </span>
                <span className="flex flex-wrap items-center justify-center gap-1">
                  {count > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[0.6rem] font-bold text-white">{count}</span>}
                  {eventCount > 0 && <span className="rounded-full bg-purple-600 px-1.5 text-[0.6rem] font-bold text-white" title="Events & activities">{eventCount}</span>}
                  {sessionCount > 0 && <span className="rounded-full bg-emerald-600 px-1.5 text-[0.6rem] font-bold text-white" title="Practice / mock sessions">{sessionCount}</span>}
                  {studyCount > 0 && <span className="rounded-full bg-sky-600 px-1.5 text-[0.6rem] font-bold text-white" title="Study timer sessions">{studyCount}</span>}
                  {examCount > 0 && <span className="size-1.5 rounded-full bg-amber-500" title="Exam date" />}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-[0.65rem] text-muted">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand-600" /> To-dos</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-purple-600" /> Events & activities</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-600" /> Practice / mock</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-600" /> Study timer</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-500" /> Exam date</span>
          </div>
          <span className="font-semibold text-ink">
            Selected: {fromKey(selectedDate).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}
            {' · '}{selectedTasks.length} tasks, {selectedEvents.length} events, {(attemptsByDate.get(selectedDate) ?? []).length} drills, {(studySessionsByDate.get(selectedDate) ?? []).length} study sessions
            {selectedExams.length > 0 && `, ${selectedExams.join(' / ')} exam`}
          </span>
        </div>
      </section>

      {/* Tasks & Events side by side */}
      <div className="grid min-w-0 gap-5 md:grid-cols-2">
        <section className="card flex min-w-0 flex-col p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="heading flex items-center gap-2 text-base">
              <ListTodo size={18} className="text-brand-500" /> Tasks
            </h2>
            <button type="button" className="btn btn-primary !px-3 !py-1.5 !text-xs" onClick={() => setModal('task')}>
              <Plus size={14} /> Add task
            </button>
          </div>
          <div className="scrollbar-thin max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {pendingSlots.map((slot) =>
              slot.kind === 'deck' ? (
                <TaskDeck
                  key={slot.id}
                  tasks={slot.tasks}
                  onToggle={(id) => void toggleTodo(id)}
                  onEdit={(task) => openEditor('task', task)}
                  onDelete={(id) => void removeTodo(id)}
                  timeFormat24={settings.timeFormat24}
                  todayKey={today}
                />
              ) : (
                <div key={slot.id}>{taskRow(slot.task)}</div>
              ),
            )}
            {Array.from({ length: Math.max(0, 5 - pendingSlots.length) }, (_, index) => (
              <button
                key={`task-placeholder-${index}`}
                type="button"
                onClick={() => setModal('task')}
                className="flex h-[76px] w-full shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-[0.7rem] text-muted/80 transition hover:border-brand-400 hover:text-ink"
              >
                Add a task
              </button>
            ))}
          </div>

          {completedSlots.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setShowCompleted((value) => !value)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-muted hover:bg-surface-2"
                aria-expanded={showCompleted}
              >
                <ChevronDown size={15} className={cn('transition-transform', showCompleted && 'rotate-180')} />
                Completed ({completedTasks.length})
              </button>
              {showCompleted && (
                <div className="mt-2 space-y-2">
                  {completedSlots.map((slot) =>
                    slot.kind === 'deck' ? (
                      <TaskDeck
                        key={slot.id}
                        tasks={slot.tasks}
                        onToggle={(id) => void toggleTodo(id)}
                        onEdit={(task) => openEditor('task', task)}
                        onDelete={(id) => void removeTodo(id)}
                        timeFormat24={settings.timeFormat24}
                        todayKey={today}
                        completed
                      />
                    ) : (
                      <div key={slot.id}>{taskRow(slot.task)}</div>
                    ),
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="card flex min-w-0 flex-col p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="heading flex items-center gap-2 text-base">
              <CalendarPlus size={18} className="text-purple-500" /> Upcoming Events & Activities
            </h2>
            <button type="button" className="btn btn-primary !px-3 !py-1.5 !text-xs" onClick={() => setModal('event')}>
              <Plus size={14} /> Add event
            </button>
          </div>
          <FixedSlotList
            items={upcomingEvents}
            getKey={(event) => event.id}
            renderItem={eventRow}
            placeholder="Add an event / activity"
            onPlaceholderClick={() => setModal('event')}
          />

          {pastEvents.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setShowPastEvents((value) => !value)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-muted hover:bg-surface-2"
                aria-expanded={showPastEvents}
              >
                <ChevronDown size={15} className={cn('transition-transform', showPastEvents && 'rotate-180')} />
                Past events ({pastEvents.length})
              </button>
              {showPastEvents && <div className="mt-2 space-y-2">{pastEvents.map(eventRow)}</div>}
            </div>
          )}
        </section>
      </div>

      {dayPopupDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setDayPopupDate(null)}
          role="presentation"
        >
          <div
            className="animate-pop-in flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-line bg-surface p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="heading text-lg">
                  {fromKey(dayPopupDate).toLocaleDateString('en-PH', {
                    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                  })}
                </h3>
                <p className="text-xs text-muted">
                  {(tasksByDate.get(dayPopupDate) ?? []).length} tasks · {(eventsByDate.get(dayPopupDate) ?? []).length} events · {(attemptsByDate.get(dayPopupDate) ?? []).length} drills · {(studySessionsByDate.get(dayPopupDate) ?? []).length} study sessions
                  {(examsByDate.get(dayPopupDate) ?? []).length > 0 &&
                    ` · ${(examsByDate.get(dayPopupDate) ?? []).join(' / ')} exam`}
                </p>
              </div>
              <button type="button" className="btn btn-ghost size-8 !px-0" onClick={() => setDayPopupDate(null)} aria-label="Close">
                <X size={17} />
              </button>
            </div>

            <div className="scrollbar-thin space-y-5 overflow-y-auto pr-1">
              {(examsByDate.get(dayPopupDate) ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {(examsByDate.get(dayPopupDate) ?? []).map((exam) => (
                    <Badge key={exam} tone="warning">{exam} exam</Badge>
                  ))}
                </div>
              )}

              <section>
                <h4 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                  <ListTodo size={14} className="text-brand-500" /> Tasks
                </h4>
                {(tasksByDate.get(dayPopupDate) ?? []).length === 0 ? (
                  <p className="text-xs text-muted">No tasks scheduled for this day.</p>
                ) : (
                  <div className="space-y-2">{(tasksByDate.get(dayPopupDate) ?? []).map(taskRow)}</div>
                )}
              </section>

              <section>
                <h4 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                  <CalendarPlus size={14} className="text-purple-500" /> Events & activities
                </h4>
                {(eventsByDate.get(dayPopupDate) ?? []).length === 0 ? (
                  <p className="text-xs text-muted">No events or activities scheduled for this day.</p>
                ) : (
                  <div className="space-y-2">{(eventsByDate.get(dayPopupDate) ?? []).map(eventRow)}</div>
                )}
              </section>

              <section>
                <h4 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                  <TrendingUp size={14} className="text-emerald-600 dark:text-emerald-400" /> Practice / mock sessions
                </h4>
                {(attemptsByDate.get(dayPopupDate) ?? []).length === 0 ? (
                  <p className="text-xs text-muted">No practice or mock sessions on this day.</p>
                ) : (
                  <div className="space-y-2">
                    {(attemptsByDate.get(dayPopupDate) ?? []).map((attempt) => {
                      const score = percent(attempt.score, attempt.total)
                      return (
                        <Link
                          key={attempt.id}
                          to={`/results/${attempt.id}`}
                          onClick={() => setDayPopupDate(null)}
                          className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 transition hover:border-emerald-400 dark:border-emerald-800 dark:bg-emerald-500/10"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-[0.65rem] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            {attempt.mode === 'mock' ? 'Mock' : 'Drill'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">
                              {attempt.mode === 'mock' ? 'Mock exam' : 'Practice'} · {catalog.programs.find((item) => item.id === attempt.programId)?.code}
                            </span>
                            <span className="block text-[0.7rem] text-muted">
                              {formatDuration(attempt.durationSeconds)} · {new Date(attempt.completedAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}
                            </span>
                          </span>
                          <span className={cn('shrink-0 text-sm font-bold', score >= 75 ? 'text-emerald-600 dark:text-emerald-400' : score >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                            {score}%
                          </span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </section>

              <section>
                <h4 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
                  <Timer size={14} className="text-sky-600 dark:text-sky-400" /> Study timer sessions
                </h4>
                {(studySessionsByDate.get(dayPopupDate) ?? []).length === 0 ? (
                  <p className="text-xs text-muted">No study timer sessions logged on this day.</p>
                ) : (
                  <div className="space-y-2">
                    {(studySessionsByDate.get(dayPopupDate) ?? []).map((session) => (
                      <div
                        key={session.id}
                        className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50/50 p-2.5 dark:border-sky-800 dark:bg-sky-500/10"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                          <Timer size={15} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold">Study session · {formatDuration(session.durationSeconds)}</p>
                          <p className="text-[0.7rem] text-muted">
                            {new Date(session.createdAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void removeStudySession(session.id)}
                          className="btn btn-ghost size-7 !px-0"
                          title="Delete study session"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                className="btn btn-secondary !text-xs"
                onClick={() => { setDayPopupDate(null); setModal('task') }}
              >
                <Plus size={14} /> Add task
              </button>
              <button
                type="button"
                className="btn btn-secondary !text-xs"
                onClick={() => { setDayPopupDate(null); setModal('event') }}
              >
                <CalendarPlus size={14} /> Add event
              </button>
              <button type="button" className="btn btn-primary !text-xs" onClick={() => setDayPopupDate(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {modal && (
        <TaskEventModal
          mode={modal}
          initial={{ title: '', date: selectedDate, time: '', notes: '', programId: '', repeat: 'none', endDate: '', repeatDays: [] }}
          programs={availablePrograms.map((item) => ({ id: item.id, code: item.code }))}
          onClose={() => setModal(null)}
          onSubmit={(values) => {
            if (modal === 'task') {
              void addTodo(values)
              jumpToDate(values.date)
            } else {
              void handleAddEvent({
                title: values.title,
                date: values.date,
                time: values.time,
                description: values.notes,
              })
            }
          }}
        />
      )}

      {editing && (
        <TaskEventModal
          mode={editing.mode}
          isEditing
          initial={
            'done' in editing.item
              ? {
                  title: editing.item.title,
                  date: taskDisplayDate(editing.item),
                  time: editing.item.time,
                  notes: editing.item.notes,
                  programId: editing.item.programId ?? '',
                  repeat: editing.item.repeat ?? 'none',
                  endDate: editing.item.endDate ?? '',
                  repeatDays: editing.item.repeatDays ?? [],
                }
              : {
                  title: editing.item.title,
                  date: editing.item.date,
                  time: editing.item.time,
                  notes: editing.item.description,
                  programId: '',
                  repeat: 'none',
                  endDate: '',
                  repeatDays: [],
                }
          }
          programs={availablePrograms.map((item) => ({ id: item.id, code: item.code }))}
          onClose={() => setEditing(null)}
          onSubmit={handleEditSubmit}
          onDelete={() => {
            if (editing.mode === 'task') void removeTodo(editing.item.id)
            else void removeEvent(editing.item.id)
          }}
        />
      )}
    </div>
  )
}
