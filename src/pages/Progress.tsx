import { ArrowRight, BarChart3, ChevronLeft, ChevronRight, Clock3, Flame, Maximize2, Minus, Plus, Target, Timer, Trash2, TrendingUp, Trophy, X, ZoomIn } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TrendChart } from '../components/TrendChart'
import { accentStyles, Badge, EmptyState, PageHeader, StatCard } from '../components/ui'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import type { ProgramId } from '../lib/types'
import { cn, formatDate, formatDuration, localDateKey, percent } from '../lib/utils'

function monthLabel(year: number, month: number): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1))
}

export function Progress() {
  const { user } = useAuth()
  const {
    catalog,
    attempts,
    loadingAttempts,
    availablePrograms,
    program,
    topic,
    programMastery,
    topicMastery,
    studySessions,
    removeStudySession,
    clearProgress,
  } = useApp()
  const [filterProgram, setFilterProgram] = useState<ProgramId | 'all'>(
    () => user?.programId ?? availablePrograms[0]?.id ?? 'all',
  )
  const [showAllHistory, setShowAllHistory] = useState(false)
  const [trendMonth, setTrendMonth] = useState(() => localDateKey(new Date().toISOString()).slice(0, 7))
  const [trendTab, setTrendTab] = useState<'accuracy' | 'time'>('accuracy')
  const [zoomTab, setZoomTab] = useState<'accuracy' | 'time' | null>(null)
  const [zoomLevel, setZoomLevel] = useState(2)

  const allAnswers = attempts.flatMap((attempt) => attempt.answers)
  const answered = allAnswers.length
  const correct = allAnswers.filter((answer) => answer.correct).length
  const accuracy = percent(correct, answered)
  // All logged study timer records (excludes practice/mock attempt durations).
  const totalStudySeconds = studySessions.reduce((sum, item) => sum + item.durationSeconds, 0)
  const best = attempts.reduce((max, item) => Math.max(max, percent(item.score, item.total)), 0)
  const highestStreak = useMemo(() => {
    const days = new Set(attempts.map((item) => item.completedAt.slice(0, 10)))
    let streak = 0
    const cursor = new Date()
    for (;;) {
      const key = cursor.toISOString().slice(0, 10)
      if (!days.has(key)) break
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    }
    return streak
  }, [attempts])

  const [trendYear, trendMonthNumber] = trendMonth.split('-').map(Number)
  const daysInMonth = new Date(trendYear, trendMonthNumber, 0).getDate()
  const dailyAccuracy = useMemo(() => {
    const buckets = new Map<number, { score: number; total: number; sessions: typeof attempts }>()
    for (const attempt of attempts) {
      const key = localDateKey(attempt.completedAt)
      if (!key.startsWith(trendMonth)) continue
      const day = Number(key.slice(8, 10))
      const bucket = buckets.get(day) ?? { score: 0, total: 0, sessions: [] }
      bucket.score += attempt.score
      bucket.total += attempt.total
      bucket.sessions.push(attempt)
      buckets.set(day, bucket)
    }
    return Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1
      const bucket = buckets.get(day)
      return {
        day,
        value: bucket && bucket.total > 0 ? percent(bucket.score, bucket.total) : null,
        sessions: bucket?.sessions ?? [],
      }
    })
  }, [attempts, trendMonth, daysInMonth])

  const activeDays = dailyAccuracy.filter((item) => item.value !== null)
  const monthAverage = Math.round(
    activeDays.reduce((sum, item) => sum + (item.value ?? 0), 0) / Math.max(1, activeDays.length),
  )

  const dailyTime = useMemo(() => {
    const practice = new Map<number, number>()
    const timer = new Map<number, number>()
    for (const attempt of attempts) {
      const key = localDateKey(attempt.completedAt)
      if (!key.startsWith(trendMonth)) continue
      const day = Number(key.slice(8, 10))
      practice.set(day, (practice.get(day) ?? 0) + attempt.durationSeconds)
    }
    for (const session of studySessions) {
      if (!session.date.startsWith(trendMonth)) continue
      const day = Number(session.date.slice(8, 10))
      timer.set(day, (timer.get(day) ?? 0) + session.durationSeconds)
    }
    return Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1
      const practiceHours = (practice.get(day) ?? 0) / 3600
      const timerHours = (timer.get(day) ?? 0) / 3600
      return { day, practiceHours, timerHours, overallHours: practiceHours + timerHours }
    })
  }, [attempts, studySessions, trendMonth, daysInMonth])

  const monthTimerHours = dailyTime.reduce((sum, item) => sum + item.timerHours, 0)



  function shiftTrendMonth(delta: number) {
    const date = new Date(trendYear, trendMonthNumber - 1 + delta, 1)
    setTrendMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`)
  }

  const topicRows = catalog.topics
    .filter((item) => filterProgram === 'all' || item.programId === filterProgram)
    .map((item) => ({ topic: item, mastery: topicMastery(item.id) }))
    .sort((a, b) => {
      const aTouched = a.mastery.answered > 0 ? 1 : 0
      const bTouched = b.mastery.answered > 0 ? 1 : 0
      if (aTouched !== bTouched) return bTouched - aTouched
      return a.mastery.accuracy - b.mastery.accuracy
    })

  const history = showAllHistory ? attempts : attempts.slice(0, 5)

  if (loadingAttempts) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="flex flex-col items-center gap-3 text-muted">
          <span className="size-7 animate-spin rounded-full border-2 border-line border-t-brand-500" />
          <span className="text-sm">Loading your progress…</span>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        eyebrow="Your numbers"
        title="Progress & analytics"
        description="Every attempt tells a story. Use these numbers to decide what to study next."
        actions={
          attempts.length > 0 ? (
            <button
              type="button"
              className="btn btn-secondary !text-rose-600 dark:!text-rose-400"
              onClick={() => {
                if (window.confirm('Delete all your saved attempts and reset your progress? This cannot be undone.')) {
                  void clearProgress()
                }
              }}
            >
              <Trash2 size={16} /> Clear progress
            </button>
          ) : undefined
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<Target size={18} />} label="Total attempts" value={attempts.length} hint={`${answered} questions answered`} />
        <StatCard icon={<TrendingUp size={18} />} label="Overall accuracy" value={`${accuracy}%`} hint={`${correct} correct answers`} tone="emerald" />
        <StatCard icon={<Trophy size={18} />} label="Best score" value={`${best}%`} hint="Single session high" tone="amber" />
        <StatCard
          icon={<Timer size={18} />}
          label="Study time"
          value={formatDuration(totalStudySeconds)}
          hint={`${(totalStudySeconds / 3600).toFixed(1)} h · all timer records`}
          tone="cyan"
        />
      </div>

      {attempts.length === 0 && studySessions.length === 0 ? (
        <EmptyState
          icon="📊"
          title="Your progress starts here"
          description="Complete a practice drill or mock exam and your accuracy, trends and topic mastery will show up here."
          action={<Link to="/practice" className="btn btn-primary">Start a session <ArrowRight size={15} /></Link>}
        />
      ) : (
        <>
          {/* Trend */}
          <section className="card mb-6 p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Trend charts">
                <button
                  type="button"
                  role="tab"
                  aria-selected={trendTab === 'accuracy'}
                  onClick={() => setTrendTab('accuracy')}
                  className={cn('btn !px-3 !py-1.5 !text-xs', trendTab === 'accuracy' ? 'btn-primary' : 'btn-secondary')}
                >
                  <BarChart3 size={14} /> Accuracy trend
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={trendTab === 'time'}
                  onClick={() => setTrendTab('time')}
                  className={cn('btn !px-3 !py-1.5 !text-xs', trendTab === 'time' ? 'btn-primary' : 'btn-secondary')}
                >
                  <Clock3 size={14} /> Time trend
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <button type="button" className="btn btn-secondary size-7 !px-0" onClick={() => shiftTrendMonth(-1)} aria-label="Previous month">
                    <ChevronLeft size={14} />
                  </button>
                  <span className="min-w-28 text-center text-xs font-semibold">{monthLabel(trendYear, trendMonthNumber)}</span>
                  <button type="button" className="btn btn-secondary size-7 !px-0" onClick={() => shiftTrendMonth(1)} aria-label="Next month">
                    <ChevronRight size={14} />
                  </button>
                </div>
                <Badge tone="warning"><Flame size={12} /> {highestStreak}-day streak</Badge>
                {trendTab === 'accuracy' ? (
                  <Badge tone="brand"><BarChart3 size={12} /> Avg {monthAverage}%</Badge>
                ) : (
                  <Badge tone="brand"><Clock3 size={12} /> {monthTimerHours.toFixed(1)}h this month</Badge>
                )}
              </div>
            </div>

            <p className="mb-3 flex items-center gap-1.5 text-xs text-muted">
              <ZoomIn size={13} /> Tap the graph to open a zoomable view
            </p>
            <button
              type="button"
              onClick={() => { setZoomTab(trendTab); setZoomLevel(2) }}
              className="block w-full rounded-xl border border-transparent p-1 text-left transition hover:border-brand-300 hover:bg-surface-2"
              aria-label={`Open zoomable ${trendTab === 'accuracy' ? 'accuracy' : 'time'} trend`}
            >
              <TrendChart
                tab={trendTab}
                dailyAccuracy={dailyAccuracy}
                dailyTime={dailyTime}
                monthAverage={monthAverage}
                monthTimerHours={monthTimerHours}
              />
            </button>
          </section>

          {/* Program mastery */}
          <section className="mb-6">
            <h2 className="heading mb-4 text-lg">Program mastery</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {catalog.programs.map((item) => {
                const mastery = programMastery(item.id)
                const styles = accentStyles[item.accent]
                return (
                  <div key={item.id} className="card p-5">
                    <div className="flex items-center gap-3">
                      <span className={`grid size-10 place-items-center rounded-xl text-xl ${styles.tile}`}>{item.glyph}</span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-xs font-bold tracking-wider ${styles.text}`}>{item.code}</p>
                        <p className="truncate text-sm font-semibold">{item.shortName}</p>
                      </div>
                      <span className="text-xl font-bold">{mastery.accuracy}%</span>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                      <div><p className="text-sm font-bold">{mastery.answered}</p><p className="text-[0.65rem] text-muted">Answers</p></div>
                      <div className="border-x border-line"><p className="text-sm font-bold">{mastery.topicsTouched}/{mastery.topicsTotal}</p><p className="text-[0.65rem] text-muted">Topics</p></div>
                      <div><p className="text-sm font-bold">{mastery.lastPracticed ? formatDate(mastery.lastPracticed) : '—'}</p><p className="text-[0.65rem] text-muted">Last practiced</p></div>
                    </div>
                    <Link to={`/practice?program=${item.id}`} className="btn btn-secondary mt-4 w-full !text-xs">
                      Review {item.code} <ArrowRight size={14} />
                    </Link>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Topic mastery achievement board */}
          <section className="card mb-6 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5">
              <div>
                <h2 className="heading text-base">Topic mastery</h2>
                <p className="text-xs text-muted">
                  Earn a badge for every topic. Rows scroll after five.
                  {' · '}
                  {topicRows.filter((row) => row.mastery.answered > 0).length}/{topicRows.length} unlocked
                </p>
              </div>
              <select className="input !w-auto min-w-40 !py-1.5 !text-xs" value={filterProgram} onChange={(event) => setFilterProgram(event.target.value as ProgramId | 'all')}>
                <option value="all">All programs</option>
                {availablePrograms.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
              </select>
            </div>
            <div className="scrollbar-thin max-h-[34rem] overflow-y-auto p-4 sm:p-5">
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-3">
                {topicRows.map(({ topic: item, mastery }) => {
                  const unlocked = mastery.answered > 0
                  const progress = unlocked ? mastery.accuracy : 0
                  const level = mastery.accuracy >= 75 ? 'gold' : mastery.accuracy >= 50 ? 'silver' : 'bronze'
                  const styles = accentStyles[program(item.programId)?.accent ?? 'indigo']
                  const subject = catalog.subjects.find((candidate) => candidate.id === item.subjectId)
                  const subjectLabel = subject?.code || subject?.name || 'Subject'
                  const radius = 16
                  const circumference = 2 * Math.PI * radius
                  return (
                    <Link
                      key={item.id}
                      to={`/practice?program=${item.programId}&topic=${item.id}`}
                      title={`${item.name} · ${subject?.name ?? 'Subject'} · ${unlocked ? `${mastery.accuracy}% accuracy from ${mastery.answered} answers` : 'Not started'}`}
                      className={cn(
                        'group flex min-w-0 flex-col items-center gap-2 rounded-xl border p-2 text-center transition sm:p-3',
                        unlocked
                          ? cn(styles.tile, 'border-transparent hover:scale-[1.02]')
                          : 'border-dashed border-line bg-surface-2 text-muted hover:border-brand-300',
                      )}
                    >
                      <span className="relative grid size-14 shrink-0 place-items-center sm:size-20">
                        <svg viewBox="0 0 36 36" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
                          <circle
                            cx="18"
                            cy="18"
                            r={radius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            className="text-line/70"
                          />
                          <circle
                            cx="18"
                            cy="18"
                            r={radius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeDasharray={`${(progress / 100) * circumference} ${circumference}`}
                            className={cn(
                              'transition-all',
                              !unlocked
                                ? 'text-line'
                                : level === 'gold'
                                  ? 'text-amber-500'
                                  : level === 'silver'
                                    ? 'text-slate-400'
                                    : 'text-orange-500',
                            )}
                          />
                        </svg>
                        <span className="text-xl sm:text-3xl">
                          {unlocked ? (level === 'gold' ? '🥇' : level === 'silver' ? '🥈' : '🥉') : '🔒'}
                        </span>
                      </span>
                      <span className="text-xs font-bold tabular-nums">
                        {unlocked ? `${mastery.accuracy}%` : '0%'}
                      </span>
                      <span className="line-clamp-2 w-full text-[0.6rem] font-semibold leading-tight sm:text-[0.65rem]">
                        {item.name}
                      </span>
                      <span className="text-[0.55rem] uppercase tracking-wider opacity-70">
                        {subjectLabel}
                      </span>
                    </Link>
                  )
                })}
              </div>
            </div>
          </section>

          {/* History */}
          <div className="grid gap-6 lg:grid-cols-2">
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line p-5">
              <h2 className="heading text-base">Session history</h2>
              {attempts.length > 5 && (
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => setShowAllHistory((value) => !value)}>
                  {showAllHistory ? 'Show less' : 'View all'}
                </button>
              )}
            </div>
            <div className={cn('divide-y divide-line', history.length > 5 && 'scrollbar-thin max-h-[360px] overflow-y-auto')}>
              {history.map((attempt) => {
                const score = percent(attempt.score, attempt.total)
                return (
                  <Link key={attempt.id} to={`/results/${attempt.id}`} className="flex items-center gap-3 p-4 transition hover:bg-surface-2 sm:px-5">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm ${accentStyles[program(attempt.programId)?.accent ?? 'indigo'].tile}`}>
                      {attempt.mode === 'mock' ? '⏱️' : '✏️'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{attempt.mode === 'mock' ? 'Mock exam' : 'Practice'} · {program(attempt.programId)?.code}</p>
                      <p className="truncate text-[0.7rem] text-muted">
                        {attempt.topicId ? topic(attempt.topicId)?.name : 'Mixed topics'} · {formatDate(attempt.completedAt)}
                      </p>
                    </div>
                    <span className="hidden text-xs text-muted sm:block">{formatDuration(attempt.durationSeconds)}</span>
                    <span className={`w-12 text-right text-sm font-bold ${score >= 75 ? 'text-emerald-600 dark:text-emerald-400' : score >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {score}%
                    </span>
                    <ArrowRight size={15} className="text-muted" />
                  </Link>
                )
              })}
            </div>
          </section>

          {/* Study time history */}
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line p-5">
              <div>
                <h2 className="heading text-base">Study time history</h2>
                <p className="text-xs text-muted">
                  Timer sessions · {(studySessions.reduce((sum, item) => sum + item.durationSeconds, 0) / 3600).toFixed(1)}h total
                </p>
              </div>
              <Timer size={16} className="text-sky-500" />
            </div>
            {studySessions.length === 0 ? (
              <div className="p-5">
                <p className="text-xs text-muted">
                  No timer sessions yet. Use “Start study” in the header to time your study periods.
                </p>
              </div>
            ) : (
              <div className={cn('divide-y divide-line', studySessions.length > 5 && 'scrollbar-thin max-h-[360px] overflow-y-auto')}>
                {[...studySessions]
                  .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
                  .map((session) => (
                    <div key={session.id} className="flex items-center gap-3 p-4 sm:px-5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300">
                        <Timer size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{formatDuration(session.durationSeconds)}</p>
                        <p className="truncate text-[0.7rem] text-muted">
                          {formatDate(`${session.date}T${new Date(session.createdAt).toTimeString().slice(0, 8)}`)} ·{' '}
                          {new Date(session.createdAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost size-7 !px-0"
                        title="Delete study session"
                        onClick={() => void removeStudySession(session.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </section>
          </div>
        </>
      )}

      {zoomTab && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setZoomTab(null)
          }}
          role="presentation"
        >
          <div
            className="animate-pop-in flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl border border-line bg-surface p-4 shadow-2xl sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h2 className="heading flex items-center gap-2 text-base">
                  <Maximize2 size={17} className="text-brand-500" />
                  {zoomTab === 'accuracy' ? 'Accuracy trend' : 'Time trend'} · {monthLabel(trendYear, trendMonthNumber)}
                </h2>
                <p className="text-xs text-muted">Use the zoom controls or swipe sideways to see every day clearly.</p>
              </div>
              <button type="button" className="btn btn-ghost size-8 !px-0" onClick={() => setZoomTab(null)} aria-label="Close">
                <X size={17} />
              </button>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary !px-3 !py-1.5 !text-xs"
                onClick={() => setZoomLevel((level) => Math.max(1, level - 0.5))}
                aria-label="Zoom out"
              >
                <Minus size={14} /> Zoom out
              </button>
              <span className="min-w-14 text-center text-xs font-bold tabular-nums">{Math.round(zoomLevel * 100)}%</span>
              <button
                type="button"
                className="btn btn-secondary !px-3 !py-1.5 !text-xs"
                onClick={() => setZoomLevel((level) => Math.min(5, level + 0.5))}
                aria-label="Zoom in"
              >
                <Plus size={14} /> Zoom in
              </button>
              <button type="button" className="btn btn-ghost !text-xs" onClick={() => setZoomLevel(2)}>Reset</button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              <TrendChart
                tab={zoomTab}
                dailyAccuracy={dailyAccuracy}
                dailyTime={dailyTime}
                monthAverage={monthAverage}
                monthTimerHours={monthTimerHours}
                zoom={zoomLevel}
                labelSize="text-[0.65rem] sm:text-[0.7rem]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
