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
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { DateChip } from '../components/DateChip'
import { FixedSlotList } from '../components/FixedSlotList'
import { Badge, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import type { ProgramId } from '../lib/types'
import { cn } from '../lib/utils'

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

function AddItemModal({
  mode,
  initialDate,
  programs,
  onClose,
  onAddTask,
  onAddEvent,
}: {
  mode: ModalMode
  initialDate: string
  programs: Array<{ id: ProgramId; code: string }>
  onClose: () => void
  onAddTask: (input: { title: string; date: string; time: string; notes: string; programId: ProgramId | null }) => void
  onAddEvent: (input: { title: string; date: string; time: string; description: string }) => void
}) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(initialDate)
  const [time, setTime] = useState('')
  const [notes, setNotes] = useState('')
  const [programId, setProgramId] = useState<ProgramId | ''>('')
  const isTask = mode === 'task'

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !date) return
    if (isTask) {
      onAddTask({
        title: title.trim(),
        date,
        time,
        notes: notes.trim(),
        programId: programId || null,
      })
    } else {
      onAddEvent({
        title: title.trim(),
        date,
        time,
        description: notes.trim(),
      })
    }
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="animate-pop-in w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="heading flex items-center gap-2 text-lg">
            {isTask ? <ListTodo size={19} className="text-brand-500" /> : <CalendarPlus size={19} className="text-purple-500" />}
            {isTask ? 'Add a task' : 'Add event / activity'}
          </h3>
          <button type="button" className="btn btn-ghost size-8 !px-0" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">
              {isTask ? 'Task' : 'Event or activity'}
            </span>
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={isTask ? "e.g. Review Ohm's Law problems" : 'e.g. Group review session'}
              autoFocus
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Date</span>
              <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Time (optional)</span>
              <input className="input" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
          </div>
          {isTask && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Program (optional)</span>
              <select className="input" value={programId} onChange={(event) => setProgramId(event.target.value as ProgramId | '')}>
                <option value="">Any program</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>{program.code}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">
              {isTask ? 'Notes (optional)' : 'Description (optional)'}
            </span>
            <textarea
              className="input min-h-16 resize-y"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={isTask ? 'Topics, pages, reminders…' : 'Location, topics, reminders…'}
            />
          </label>
          <div className="flex gap-2 pt-2">
            <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary flex-1">
              <Plus size={15} /> Add {isTask ? 'task' : 'event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function Organize() {
  const {
    todos,
    events,
    examDates,
    addTodo,
    toggleTodo,
    removeTodo,
    addEvent,
    removeEvent,
    availablePrograms,
    catalog,
  } = useApp()

  const today = dateKey(new Date())
  const [selectedDate, setSelectedDate] = useState(today)
  const [viewDate, setViewDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [modal, setModal] = useState<ModalMode | null>(null)
  const [dayPopupDate, setDayPopupDate] = useState<string | null>(null)
  const [showCompleted, setShowCompleted] = useState(false)
  const [showPastEvents, setShowPastEvents] = useState(false)
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(null)

  useEffect(() => {
    if (!highlightedEventId) return
    const timer = window.setTimeout(() => setHighlightedEventId(null), 4000)
    return () => window.clearTimeout(timer)
  }, [highlightedEventId])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, typeof todos>()
    for (const task of todos) {
      const list = map.get(task.date) ?? []
      list.push(task)
      map.set(task.date, list)
    }
    for (const list of map.values()) list.sort((a, b) => a.time.localeCompare(b.time))
    return map
  }, [todos])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, typeof events>()
    for (const event of events) {
      const list = map.get(event.date) ?? []
      list.push(event)
      map.set(event.date, list)
    }
    for (const list of map.values()) list.sort((a, b) => a.time.localeCompare(b.time))
    return map
  }, [events])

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

  const sortedTasks = [...todos].sort(
    (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
  )
  const activeTasks = sortedTasks.filter((task) => !task.done)
  const completedTasks = sortedTasks.filter((task) => task.done)
  const sortedEvents = [...events].sort(
    (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
  )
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
          <button type="button" onClick={() => jumpToDate(event.date)} className="block w-full text-left">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <span className="truncate">{event.title}</span>
              {isNew && <Badge tone="brand" className="shrink-0">Added</Badge>}
            </p>
          </button>
          <div className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-muted">
            <span className="flex shrink-0 items-center gap-1"><Clock3 size={11} /> {event.time || 'Anytime'}</span>
            {event.description && <span className="truncate">{event.description}</span>}
          </div>
        </div>
        <DateChip date={event.date} label={shortDate(event.date)} tone="event" />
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
    const isToday = !task.done && task.date === today
    return (
      <div
        key={task.id}
        className={cn(
          'flex h-full items-center gap-3 rounded-xl border p-2.5',
          task.done
            ? 'border-line bg-surface-2 opacity-60'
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
          <button type="button" onClick={() => jumpToDate(task.date)} className="block w-full text-left">
            <p className={cn('truncate text-sm font-semibold', task.done && 'line-through')}>{task.title}</p>
          </button>
          <div className="mt-0.5 flex items-center gap-2 overflow-hidden text-[0.7rem] text-muted">
            {task.time && <span className="flex shrink-0 items-center gap-1"><Clock3 size={11} /> {task.time}</span>}
            {task.programId && <Badge tone="neutral" className="shrink-0">{catalog.programs.find((item) => item.id === task.programId)?.code}</Badge>}
            {task.notes && <span className="truncate">{task.notes}</span>}
          </div>
        </div>
        <DateChip date={task.date} label={shortDate(task.date)} tone="task" />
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
                  {examCount > 0 && <span className="size-1.5 rounded-full bg-amber-500" title="Board exam" />}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-[0.65rem] text-muted">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand-600" /> To-dos</span>
            <span className="flex items-center gap-1.5"><span className="rounded-full bg-purple-600 px-1.5 text-[0.55rem] font-bold text-white">N</span> Events & activities</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-500" /> Board exam date</span>
          </div>
          <span className="font-semibold text-ink">
            Selected: {fromKey(selectedDate).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}
            {' · '}{selectedTasks.length} tasks, {selectedEvents.length} events
            {selectedExams.length > 0 && `, ${selectedExams.join(' / ')} exam`}
          </span>
        </div>
      </section>

      {/* Tasks & Events side by side */}
      <div className="grid gap-5 md:grid-cols-2">
        <section className="card flex flex-col p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="heading flex items-center gap-2 text-base">
              <ListTodo size={18} className="text-brand-500" /> Tasks
            </h2>
            <button type="button" className="btn btn-primary !px-3 !py-1.5 !text-xs" onClick={() => setModal('task')}>
              <Plus size={14} /> Add task
            </button>
          </div>
          <FixedSlotList
            items={activeTasks}
            getKey={(task) => task.id}
            renderItem={taskRow}
            placeholder="Add a task"
            onPlaceholderClick={() => setModal('task')}
          />

          {completedTasks.length > 0 && (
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
                <div className="mt-2 space-y-2">{completedTasks.map(taskRow)}</div>
              )}
            </div>
          )}
        </section>

        <section className="card flex flex-col p-5">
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
                  {(tasksByDate.get(dayPopupDate) ?? []).length} tasks · {(eventsByDate.get(dayPopupDate) ?? []).length} events
                  {(examsByDate.get(dayPopupDate) ?? []).length > 0 &&
                    ` · ${(examsByDate.get(dayPopupDate) ?? []).join(' / ')} exam`}
                </p>
              </div>
              <button type="button" className="btn btn-ghost size-8 !px-0" onClick={() => setDayPopupDate(null)} aria-label="Close">
                <X size={17} />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto pr-1">
              {(examsByDate.get(dayPopupDate) ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {(examsByDate.get(dayPopupDate) ?? []).map((exam) => (
                    <Badge key={exam} tone="warning">{exam} board exam</Badge>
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
        <AddItemModal
          mode={modal}
          initialDate={selectedDate}
          programs={availablePrograms.map((item) => ({ id: item.id, code: item.code }))}
          onClose={() => setModal(null)}
          onAddTask={(input) => void addTodo(input)}
          onAddEvent={(input) => void handleAddEvent(input)}
        />
      )}
    </div>
  )
}
