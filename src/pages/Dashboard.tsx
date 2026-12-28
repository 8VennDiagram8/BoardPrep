import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Clock3,
  Maximize2,
  Minus,
  Plus,
  ListTodo,
  Lock,
  Play,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { DateChip } from '../components/DateChip'
import { ExamCountdown } from '../components/ExamCountdown'
import { FixedSlotList } from '../components/FixedSlotList'
import { TaskEventModal, type TaskEventFormValues } from '../components/TaskEventModal'
import { accentStyles, Badge, EmptyState, PageHeader, ProgressBar, ProgressRing, StatCard } from '../components/ui'
import { GUEST_LOCKED_MESSAGE } from '../lib/constants'
import { readLocal, removeLocal, writeLocal } from '../lib/local'
import type { CalendarEvent, StudyTask } from '../lib/types'
import { cn, compareSchedule, taskDisplayDate, formatDate, formatDuration, formatTime, greeting, percent } from '../lib/utils'

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function shortDay(key: string): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(new Date(`${key}T00:00:00`))
}

const MOBILE_QUERY = '(max-width: 640px)'
const MIN_SLOTS = 1
const MAX_SLOTS = 6
const mobileFitSlots = () => 2
const desktopFitSlots = () => 5

function UpcomingHeightControl({
  slots,
  isCustom,
  onChange,
  onFit,
}: {
  slots: number
  isCustom: boolean
  onChange: (slots: number) => void
  onFit: () => void
}) {
  return (
    <div className="flex items-center gap-1.5" aria-label="Adjust upcoming list height">
      <span className="text-[0.7rem] font-semibold text-muted">Rows</span>
      <div className="inline-flex items-center rounded-lg border border-line bg-surface-2 p-0.5">
        <button
          type="button"
          onClick={() => onChange(Math.max(MIN_SLOTS, slots - 1))}
          disabled={slots <= MIN_SLOTS}
          className="btn btn-ghost size-6 !rounded-md !px-0"
          aria-label="Show fewer rows"
        >
          <Minus size={13} />
        </button>
        <span className="min-w-6 text-center text-xs font-bold tabular-nums text-ink">{slots}</span>
        <button
          type="button"
          onClick={() => onChange(Math.min(MAX_SLOTS, slots + 1))}
          disabled={slots >= MAX_SLOTS}
          className="btn btn-ghost size-6 !rounded-md !px-0"
          aria-label="Show more rows"
        >
          <Plus size={13} />
        </button>
      </div>
      {isCustom && (
        <button
          type="button"
          onClick={onFit}
          className="btn btn-ghost size-7 !px-0 !text-[0.65rem] font-semibold"
          title="Reset to fit this screen"
          aria-label="Reset list height to fit screen"
        >
          <Maximize2 size={13} />
        </button>
      )}
    </div>
  )
}

export function Dashboard() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const {
    catalog,
    attempts,
    examDates,
    todos,
    events,
    studySessions,
    editTodo,
    editEvent,
    removeTodo,
    removeEvent,
    availablePrograms,
    settings,
    program,
    subject,
    topic,
    programMastery,
    topicMastery,
    isProgramAvailable,
    isGuest,
  } = useApp()

  const allAnswers = attempts.flatMap((attempt) => attempt.answers)
  const answered = allAnswers.length
  const correct = allAnswers.filter((answer) => answer.correct).length
  const accuracy = percent(correct, answered)
  const mocks = attempts.filter((attempt) => attempt.mode === 'mock').length
  const touchedTopics = new Set(
    allAnswers
      .map((answer) => catalog.questions.find((question) => question.id === answer.questionId)?.topicId)
      .filter(Boolean),
  ).size

  const weakTopics = catalog.topics
    .map((item) => ({ topic: item, mastery: topicMastery(item.id) }))
    .filter((item) => item.mastery.answered > 0)
    .sort((a, b) => a.mastery.accuracy - b.mastery.accuracy)
    .slice(0, 10)

  const nextExam = examDates
    .filter((item) => new Date(item.date).getTime() > Date.now())
    .sort((a, b) => a.date.localeCompare(b.date))[0]

  // Overall study time comes from the study timer only; practice/mock time is tracked separately.
  const timerSeconds = studySessions.reduce((sum, session) => sum + session.durationSeconds, 0)

  const now = new Date()
  const todayKey = dateKey(now)
  const weekEndKey = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7))
  const upcomingTasks = todos
    .filter((task) => !task.done)
    .map((task) => ({ task, display: taskDisplayDate(task) }))
    .filter((item) => item.display <= weekEndKey)
    .sort((a, b) =>
      compareSchedule(
        { date: a.display, time: a.task.time },
        { date: b.display, time: b.task.time },
      ),
    )
  const upcomingEvents = events
    .filter((event) => event.date >= todayKey && event.date <= weekEndKey)
    .sort(compareSchedule)

  const [editing, setEditing] = useState<{ mode: 'task' | 'event'; item: StudyTask | CalendarEvent } | null>(null)

  // Adjustable list height for "Upcoming tasks & activities". Mobile defaults to
  // a shorter two-row deck so both columns fit a phone's aspect ratio; users can
  // override it and reset to the screen-fitting default at any time.
  const upcomingKey = `upcoming-slots:${user?.id ?? 'anonymous'}`
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches,
  )
  const [customSlots, setCustomSlots] = useState<number | null>(() => {
    const stored = readLocal<number | null>(upcomingKey, null)
    return typeof stored === 'number' ? Math.min(MAX_SLOTS, Math.max(MIN_SLOTS, stored)) : null
  })
  const upcomingSlots = customSlots ?? (isMobile ? mobileFitSlots() : desktopFitSlots())

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY)
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  function changeUpcomingSlots(next: number) {
    const clamped = Math.min(MAX_SLOTS, Math.max(MIN_SLOTS, next))
    setCustomSlots(clamped)
    writeLocal(upcomingKey, clamped)
  }

  function fitUpcomingSlots() {
    setCustomSlots(null)
    removeLocal(upcomingKey)
  }

  function handleEditSubmit(values: TaskEventFormValues) {
    if (!editing) return
    if (editing.mode === 'task' && 'done' in editing.item) {
      void editTodo({ ...editing.item, ...values })
    } else {
      void editEvent({
        ...(editing.item as CalendarEvent),
        title: values.title,
        date: values.date,
        time: values.time,
        description: values.notes,
      })
    }
  }

  const firstName = (user?.name ?? 'Engineer').split(' ')[0]

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${firstName}`}
        title="Your review dashboard"
        description="Pick up where you left off or start a fresh drill. Small, steady sessions beat cramming."
        actions={
          <span className="chip">
            <CalendarDays size={13} />
            {new Intl.DateTimeFormat('en-PH', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            }).format(new Date())}
          </span>
        }
      />

      {/* Hero */}
      <div className="relative mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-600 to-cyan-600 p-6 text-white shadow-xl shadow-brand-700/20 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-28 right-32 size-64 rounded-full bg-cyan-300/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <Badge className="mb-3 border-white/20 bg-white/15 text-white">
              <Sparkles size={12} /> Exam-ready routine
            </Badge>
            <h2 className="heading text-2xl leading-snug sm:text-3xl">
              {answered === 0
                ? 'Start with a short diagnostic drill.'
                : `You’ve answered ${answered.toLocaleString()} questions. Keep the streak alive.`}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              Choose a program, work through a topic, then test yourself under time pressure. Every
              attempt sharpens your weak spots.
            </p>
            {isGuest ? (
              <div
                title={GUEST_LOCKED_MESSAGE}
                className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white"
              >
                <Lock size={15} /> Guest mode — viewing only. Sign in to practice.
              </div>
            ) : (
              <div className="mt-5 flex flex-wrap gap-2">
                <Link to="/practice" className="btn bg-white text-brand-700 hover:bg-white/90">
                  <Play size={16} fill="currentColor" /> Start practicing
                </Link>
                <Link
                  to="/practice?mode=mock"
                  className="btn border-white/25 bg-white/10 text-white hover:bg-white/20"
                >
                  <Clock3 size={16} /> Timed mock exam
                </Link>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
            <div className="grid size-12 place-items-center rounded-xl bg-white/15">
              <Trophy size={24} />
            </div>
            <div>
              <p className="text-3xl font-bold leading-none">{accuracy}%</p>
              <p className="mt-1 text-xs text-white/75">Overall accuracy</p>
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard icon={<Target size={18} />} label="Questions answered" value={answered.toLocaleString()} hint="Across all programs" />
        <StatCard icon={<Zap size={18} />} label="Accuracy" value={`${accuracy}%`} hint="Correct over attempted" tone="emerald" />
        <StatCard
          icon={<Timer size={18} />}
          label="Total study time"
          value={`${(timerSeconds / 3600).toFixed(1)} h`}
          hint={`${studySessions.length} timer session${studySessions.length === 1 ? '' : 's'}`}
          tone="cyan"
        />
        <StatCard icon={<Clock3 size={18} />} label="Mock exams" value={mocks} hint="Timed full-length runs" tone="amber" />
        <StatCard icon={<BookOpen size={18} />} label="Topics covered" value={`${touchedTopics}/${catalog.topics.length}`} hint="Unique topics practiced" tone="cyan" />
      </div>

      {/* Exam countdown */}
      <section className="mb-8">
        {nextExam ? (
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-brand-900 p-5 text-white shadow-xl sm:p-6">
            <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-brand-500/20 blur-3xl" />
            <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Badge className="border-white/20 bg-white/15 text-white">
                    <CalendarClock size={12} /> Next exam
                  </Badge>
                  <Badge className="border-white/20 bg-white/10 text-white">
                    {program(nextExam.programId)?.code}
                  </Badge>
                </div>
                <h2 className="heading text-xl sm:text-2xl">
                  {nextExam.label || `${program(nextExam.programId)?.shortName} exam`}
                </h2>
                <p className="mt-1 text-xs text-white/70">Stay consistent — every session counts.</p>
              </div>
              <div className="w-full lg:max-w-md">
                <ExamCountdown date={nextExam.date} />
              </div>
            </div>
          </div>
        ) : (
          <div className="card flex flex-wrap items-center gap-4 p-5">
            <span className="grid size-12 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              <CalendarClock size={22} />
            </span>
            <div className="flex-1">
              <h2 className="heading text-base">Set your exam date</h2>
              <p className="mt-1 text-xs text-muted">
                Add your exam date in Settings and a live countdown will appear here.
              </p>
            </div>
            <Link to="/settings" className="btn btn-secondary !text-xs">
              Add exam date <ArrowRight size={14} />
            </Link>
          </div>
        )}
      </section>

      {/* Upcoming tasks & events */}
      <section className="mb-8">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="heading text-lg">Upcoming tasks & activities</h2>
            <p className="text-xs text-muted">Overdue and scheduled within the next 7 days · tap an item to view or edit</p>
          </div>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <UpcomingHeightControl
              slots={upcomingSlots}
              isCustom={customSlots !== null}
              onChange={changeUpcomingSlots}
              onFit={fitUpcomingSlots}
            />
            <Link to="/organize" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
              Manage in Organize
            </Link>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="card p-4 sm:p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <ListTodo size={16} className="text-brand-500" /> To-dos
            </h3>
            <FixedSlotList
              items={upcomingTasks}
              getKey={(item) => item.task.id}
              rowHeight={68}
              slots={upcomingSlots}
              maxHeight={isMobile ? '40dvh' : undefined}
              placeholder="Add a task"
              onPlaceholderClick={() => navigate('/organize')}
              renderItem={(item) => {
                const task = item.task
                const isToday = item.display === todayKey
                // Only a task from an earlier day counts as overdue; today's tasks wait for the day to end.
                const isOverdue = !task.done && item.display < todayKey
                return (
                  <button
                    type="button"
                    onClick={() => setEditing({ mode: 'task', item: task })}
                    className={cn(
                      'flex h-full w-full items-center gap-3 rounded-lg border bg-surface-2 p-2 text-left transition hover:border-brand-300',
                      isOverdue
                        ? 'border-rose-500 bg-rose-50/40 ring-1 ring-rose-500/40 dark:bg-rose-500/10'
                        : isToday
                          ? 'border-brand-500 ring-1 ring-brand-500/50'
                          : 'border-line',
                    )}
                    title="View or edit details"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold">{task.title}</span>
                      <span
                        className={cn(
                          'flex items-center gap-1 text-[0.65rem] font-medium',
                          isOverdue
                            ? 'font-semibold text-rose-600 dark:text-rose-400'
                            : 'text-brand-600 dark:text-brand-400',
                        )}
                      >
                        <Clock3 size={11} /> {isOverdue ? 'Overdue' : formatTime(task.time, settings.timeFormat24)}
                      </span>
                      {task.notes && <span className="block truncate text-[0.65rem] text-muted/80">{task.notes}</span>}
                    </span>
                    <DateChip date={item.display} label={shortDay(item.display)} tone="task" isToday={isToday} />
                  </button>
                )
              }}
            />
          </div>
          <div className="card p-4 sm:p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <CalendarPlus size={16} className="text-purple-500" /> Events & activities
            </h3>
            <FixedSlotList
              items={upcomingEvents}
              getKey={(event) => event.id}
              rowHeight={68}
              slots={upcomingSlots}
              maxHeight={isMobile ? '40dvh' : undefined}
              placeholder="Add an event / activity"
              onPlaceholderClick={() => navigate('/organize')}
              renderItem={(event) => {
                const isToday = event.date === todayKey
                return (
                  <button
                    type="button"
                    onClick={() => setEditing({ mode: 'event', item: event })}
                    className={cn(
                      'flex h-full w-full items-center gap-3 rounded-lg border bg-surface-2 p-2 text-left transition hover:border-purple-300',
                      isToday ? 'border-purple-500 ring-1 ring-purple-500/60' : 'border-line',
                    )}
                    title="View or edit details"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold">{event.title}</span>
                      <span className="block text-[0.65rem] font-medium text-purple-600 dark:text-purple-400">
                        {formatTime(event.time, settings.timeFormat24)}
                      </span>
                      {event.description && <span className="block truncate text-[0.65rem] text-muted/80">{event.description}</span>}
                    </span>
                    <DateChip date={event.date} label={shortDay(event.date)} tone="event" isToday={isToday} />
                  </button>
                )
              }}
            />
          </div>
        </div>
      </section>

      {/* Programs */}
      <section className="mb-8">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="heading text-lg">Your programs</h2>
            <p className="text-xs text-muted">Your programs, one focused workspace.</p>
          </div>
          <Link to="/programs" className="flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
            Browse all <ChevronRight size={14} />
          </Link>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {catalog.programs.map((item) => {
            const styles = accentStyles[item.accent]
            const mastery = programMastery(item.id)
            const questionCount = catalog.questions.filter((q) => q.programId === item.id).length
            const cardCount = catalog.flashcards.filter((f) => f.programId === item.id).length
            const progress = percent(mastery.topicsTouched, mastery.topicsTotal)
            const unlocked = isProgramAvailable(item.id)
            return (
              <div key={item.id} className={cn('card animate-fade-up p-5', !unlocked && 'opacity-70')}>
                <div className="flex items-start gap-4">
                  <span className={`grid size-12 shrink-0 place-items-center rounded-2xl text-2xl ${styles.tile}`}>
                    {item.glyph}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-xs font-bold tracking-wider ${styles.text}`}>{item.code}</span>
                      {item.id === 'ecele' && unlocked && <Badge tone="brand">Most popular</Badge>}
                      {!unlocked && <Badge tone="neutral"><Lock size={11} /> Locked</Badge>}
                    </div>
                    <h3 className="heading mt-1 text-base leading-snug">{item.shortName}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{item.description}</p>
                  </div>
                  <ProgressRing value={progress} barClassName={styles.ring} />
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2 rounded-xl bg-surface-2 p-3 text-center">
                  <div>
                    <p className="text-sm font-bold">{mastery.topicsTotal}</p>
                    <p className="text-[0.65rem] text-muted">Topics</p>
                  </div>
                  <div className="border-x border-line">
                    <p className="text-sm font-bold">{questionCount}</p>
                    <p className="text-[0.65rem] text-muted">Questions</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold">{cardCount}</p>
                    <p className="text-[0.65rem] text-muted">Flashcards</p>
                  </div>
                </div>
                {unlocked ? (
                  <div className="mt-4 flex items-center gap-2">
                    <Link to={`/programs/${item.id}`} className="btn btn-secondary flex-1">
                      Review topics <ArrowRight size={15} />
                    </Link>
                    {isGuest ? (
                      <span
                        title={GUEST_LOCKED_MESSAGE}
                        className="btn btn-secondary cursor-not-allowed opacity-60"
                      >
                        <Lock size={14} /> Mock exam
                      </span>
                    ) : (
                      <Link to={`/practice?program=${item.id}&mode=mock`} className="btn btn-primary">
                        <Clock3 size={15} /> Mock exam
                      </Link>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 flex items-center gap-2 rounded-xl bg-surface-2 p-3 text-xs text-muted">
                    <Lock size={13} /> Locked for your account
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Weak topics */}
        <section className="card min-w-0 p-5">
          <h2 className="heading mb-4 text-base">Focus areas</h2>
          {weakTopics.length === 0 ? (
            <EmptyState
              icon="🎯"
              title="No focus areas yet"
              description="Answer a few questions and we’ll surface the topics that need the most attention."
              action={isGuest ? undefined : <Link to="/practice" className="btn btn-primary !text-xs">Take a drill <ArrowRight size={15} /></Link>}
            />
          ) : (
            <div className={cn('-mx-2 divide-y divide-line sm:-mx-3', weakTopics.length > 5 && 'scrollbar-thin max-h-[360px] overflow-y-auto pr-1')}>
              {weakTopics.map(({ topic: item, mastery }) => {
                const parentSubject = subject(item.subjectId)
                const styles = accentStyles[program(item.programId)?.accent ?? 'indigo']
                return (
                  <Link
                    key={item.id}
                    to={isGuest ? `/programs/${item.programId}` : `/practice?program=${item.programId}&topic=${item.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2 sm:px-3"
                  >
                    <span className={`size-2 shrink-0 rounded-full ${styles.bar}`} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{item.name}</p>
                      <p className="truncate text-[0.7rem] text-muted">
                        {program(item.programId)?.code} · {parentSubject?.name}
                      </p>
                      <ProgressBar
                        value={mastery.accuracy}
                        className="mt-2 h-1"
                        barClassName={mastery.accuracy < 60 ? 'bg-rose-500' : 'bg-amber-500'}
                      />
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{mastery.accuracy}%</p>
                      <p className="text-[0.65rem] text-muted">{mastery.answered} answered</p>
                    </div>
                    <ChevronRight size={16} className="text-muted" />
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        {/* Recent activity */}
        <section className="card min-w-0 p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="heading text-base">Recent activity</h2>
            <Link to="/progress" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
              View all
            </Link>
          </div>
          {attempts.length === 0 ? (
            <EmptyState icon="📈" title="Nothing here yet" description="Your completed drills and mock exams will appear here." />
          ) : (
            <div className={cn('-mx-2 divide-y divide-line sm:-mx-3', attempts.slice(0, 10).length > 5 && 'scrollbar-thin max-h-[360px] overflow-y-auto pr-1')}>
              {attempts.slice(0, 10).map((attempt) => {
                const item = program(attempt.programId)
                const styles = accentStyles[item?.accent ?? 'indigo']
                const score = percent(attempt.score, attempt.total)
                return (
                  <div key={attempt.id} className="flex items-center gap-3 rounded-lg px-2 py-3 sm:px-3">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm ${styles.tile}`}>
                      {attempt.mode === 'mock' ? '⏱️' : '✏️'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {attempt.mode === 'mock' ? 'Mock exam' : 'Practice drill'} · {item?.code}
                      </p>
                      <p className="truncate text-[0.7rem] text-muted">
                        {attempt.topicId ? topic(attempt.topicId)?.name : 'Mixed topics'} ·{' '}
                        {formatDate(attempt.completedAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold ${score >= 75 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {score}%
                      </p>
                      <p className="text-[0.65rem] text-muted">{formatDuration(attempt.durationSeconds)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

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
