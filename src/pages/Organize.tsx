import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListTodo,
  Plus,
  Trash2,
} from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Badge, EmptyState, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import type { ProgramId } from '../lib/types'
import { cn } from '../lib/utils'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function dateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function fromKey(key: string): Date {
  return new Date(`${key}T00:00:00`)
}

function monthLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(date)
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
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [time, setTime] = useState('')
  const [taskProgram, setTaskProgram] = useState<ProgramId | ''>('')
  const [eventTitle, setEventTitle] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [eventDescription, setEventDescription] = useState('')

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
      const code = catalog.programs.find((item) => item.id === exam.programId)?.code ?? 'Exam'
      list.push(code)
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
  const upcoming = todos
    .filter((task) => !task.done && task.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .slice(0, 6)
  const upcomingEvents = events
    .filter((event) => event.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .slice(0, 6)

  function shiftMonth(delta: number) {
    setViewDate((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1))
  }

  function addTask(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !selectedDate) return
    void addTodo({
      title: title.trim(),
      notes: notes.trim(),
      date: selectedDate,
      time,
      programId: taskProgram || null,
    })
    setTitle('')
    setNotes('')
    setTime('')
  }

  function addNewEvent(event: FormEvent) {
    event.preventDefault()
    if (!eventTitle.trim() || !selectedDate) return
    void addEvent({
      title: eventTitle.trim(),
      date: selectedDate,
      time: eventTime,
      description: eventDescription.trim(),
    })
    setEventTitle('')
    setEventTime('')
    setEventDescription('')
  }

  function jumpToDate(key: string) {
    setSelectedDate(key)
    const date = fromKey(key)
    setViewDate(new Date(date.getFullYear(), date.getMonth(), 1))
  }

  return (
    <div>
      <PageHeader
        eyebrow="Plan your review"
        title="Organize"
        description="Schedule tasks and see them automatically on the calendar. Scheduled board exam dates appear there too."
      />

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="heading mb-4 flex items-center gap-2 text-base">
              <Plus size={17} className="text-brand-500" /> Add a to-do
            </h2>
            <form onSubmit={addTask} className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Task</span>
                <input
                  className="input"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="e.g. Review Ohm's Law problems"
                  required
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Date</span>
                  <input
                    className="input"
                    type="date"
                    value={selectedDate}
                    onChange={(event) => jumpToDate(event.target.value)}
                    required
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Time (optional)</span>
                  <input className="input" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
                </label>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Program (optional)</span>
                <select
                  className="input"
                  value={taskProgram}
                  onChange={(event) => setTaskProgram(event.target.value as ProgramId | '')}
                >
                  <option value="">Any program</option>
                  {availablePrograms.map((program) => (
                    <option key={program.id} value={program.id}>{program.code}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Notes (optional)</span>
                <textarea
                  className="input min-h-16 resize-y"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Topics, pages, reminders…"
                />
              </label>
              <button type="submit" className="btn btn-primary w-full">
                <Plus size={16} /> Schedule task
              </button>
              <p className="text-center text-[0.7rem] text-muted">
                It will appear on {fromKey(selectedDate).toDateString()}.
              </p>
            </form>
          </section>

          <section className="card p-5">
            <h2 className="heading mb-4 flex items-center gap-2 text-base">
              <CalendarPlus size={17} className="text-purple-500" /> Add event / activity
            </h2>
            <form onSubmit={addNewEvent} className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Event or activity</span>
                <input
                  className="input"
                  value={eventTitle}
                  onChange={(event) => setEventTitle(event.target.value)}
                  placeholder="e.g. Review session with study group"
                  required
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Date</span>
                  <input
                    className="input"
                    type="date"
                    value={selectedDate}
                    onChange={(event) => jumpToDate(event.target.value)}
                    required
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Time (optional)</span>
                  <input className="input" type="time" value={eventTime} onChange={(event) => setEventTime(event.target.value)} />
                </label>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Description (optional)</span>
                <textarea
                  className="input min-h-16 resize-y"
                  value={eventDescription}
                  onChange={(event) => setEventDescription(event.target.value)}
                  placeholder="Location, topics, reminders…"
                />
              </label>
              <button type="submit" className="btn btn-secondary w-full">
                <CalendarPlus size={16} /> Add event
              </button>
            </form>
          </section>

          <section className="card p-5">
            <h2 className="heading mb-3 flex items-center gap-2 text-sm">
              <ListTodo size={16} className="text-brand-500" /> Upcoming to-dos
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-xs text-muted">Nothing scheduled yet.</p>
            ) : (
              <div className="space-y-2">
                {upcoming.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => jumpToDate(task.date)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface-2 p-2.5 text-left text-xs hover:border-brand-300"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-brand-50 text-[0.65rem] font-bold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                      {fromKey(task.date).getDate()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{task.title}</span>
                      <span className="block text-[0.65rem] text-muted">
                        {task.time || 'Anytime'} · {fromKey(task.date).toLocaleDateString('en-PH', { month: 'short' })}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5">
            <h2 className="heading mb-3 flex items-center gap-2 text-sm">
              <CalendarPlus size={16} className="text-purple-500" /> Upcoming events & activities
            </h2>
            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-muted">No upcoming events yet.</p>
            ) : (
              <div className="space-y-2">
                {upcomingEvents.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => jumpToDate(event.date)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface-2 p-2.5 text-left text-xs hover:border-purple-300"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-purple-50 text-[0.65rem] font-bold text-purple-700 dark:bg-purple-500/10 dark:text-purple-300">
                      {fromKey(event.date).getDate()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{event.title}</span>
                      <span className="block text-[0.65rem] text-muted">
                        {event.time || 'Anytime'} · {fromKey(event.date).toLocaleDateString('en-PH', { month: 'short' })}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-5">
          <section className="card p-4 sm:p-5">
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
                    onClick={() => jumpToDate(cell.key)}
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
                      {count > 0 && (
                        <span className="rounded-full bg-brand-600 px-1.5 text-[0.6rem] font-bold text-white">
                          {count}
                        </span>
                      )}
                      {eventCount > 0 && <span className="size-1.5 rounded-full bg-purple-500" title="Event / activity" />}
                      {examCount > 0 && <span className="size-1.5 rounded-full bg-amber-500" title="Board exam" />}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[0.65rem] text-muted">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand-600" /> To-dos</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-purple-500" /> Events & activities</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-500" /> Board exam date</span>
            </div>
          </section>

          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="heading text-base">
                {fromKey(selectedDate).toLocaleDateString('en-PH', {
                  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                })}
              </h2>
              <div className="flex flex-wrap gap-2">
                <Badge tone="neutral">{selectedTasks.length} task{selectedTasks.length === 1 ? '' : 's'}</Badge>
                <Badge tone="neutral">{selectedEvents.length} event{selectedEvents.length === 1 ? '' : 's'}</Badge>
              </div>
            </div>

            {selectedExams.length > 0 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {selectedExams.map((code, index) => (
                  <Badge key={`${code}-${index}`} tone="warning">
                    <CalendarDays size={11} /> {code} board exam
                  </Badge>
                ))}
              </div>
            )}

            {selectedEvents.length > 0 && (
              <div className="mb-4 space-y-2">
                <p className="text-[0.65rem] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                  Events & activities
                </p>
                {selectedEvents.map((event) => (
                  <div key={event.id} className="flex items-start gap-3 rounded-xl border border-purple-200 bg-purple-50/50 p-3 dark:border-purple-800 dark:bg-purple-500/10">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300">
                      <CalendarPlus size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{event.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[0.7rem] text-muted">
                        {event.time && <span className="flex items-center gap-1"><Clock3 size={12} /> {event.time}</span>}
                      </div>
                      {event.description && <p className="mt-1 text-xs leading-relaxed text-muted">{event.description}</p>}
                    </div>
                    <button type="button" onClick={() => void removeEvent(event.id)} className="btn btn-ghost size-7 !px-0" title="Delete event">
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {selectedTasks.length === 0 && selectedEvents.length === 0 ? (
              <EmptyState
                icon="📝"
                title="Nothing scheduled for this day"
                description="Add a to-do or an event on the left and it will appear here and on the calendar."
              />
            ) : selectedTasks.length > 0 ? (
              <div className="space-y-2">
                {selectedTasks.map((task) => (
                  <div
                    key={task.id}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border p-3',
                      task.done ? 'border-line bg-surface-2 opacity-60' : 'border-line bg-surface',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => void toggleTodo(task.id)}
                      className={cn(
                        'mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition',
                        task.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-line hover:border-brand-400',
                      )}
                      aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
                    >
                      {task.done && <Check size={13} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-semibold', task.done && 'line-through')}>{task.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[0.7rem] text-muted">
                        {task.time && <span className="flex items-center gap-1"><Clock3 size={12} /> {task.time}</span>}
                        {task.programId && (
                          <Badge tone="neutral">
                            {catalog.programs.find((item) => item.id === task.programId)?.code}
                          </Badge>
                        )}
                      </div>
                      {task.notes && <p className="mt-1.5 text-xs leading-relaxed text-muted">{task.notes}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeTodo(task.id)}
                      className="btn btn-ghost size-7 !px-0"
                      title="Delete task"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  )
}
