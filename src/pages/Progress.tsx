import { ArrowRight, BarChart3, ChevronLeft, ChevronRight, Clock3, Flame, Target, Timer, Trash2, TrendingUp, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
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

  const TIME_AXIS_MAX = 10
  const monthTimerHours = dailyTime.reduce((sum, item) => sum + item.timerHours, 0)

  /** Stepped area outline (step-after), closing down to the baseline. */
  function steppedArea(values: number[]): string {
    if (values.length === 0) return ''
    const width = 100 / values.length
    const y = (value: number) => 100 - Math.min(1, value / TIME_AXIS_MAX) * 100
    let path = `M0,${y(values[0]).toFixed(2)}`
    values.forEach((value, index) => {
      const nextX = ((index + 1) * width).toFixed(2)
      path += ` H${nextX} V${y(values[index + 1] ?? value).toFixed(2)}`
    })
    return `${path} V100 H0 Z`
  }

  function steppedLine(values: number[]): string {
    if (values.length === 0) return ''
    const width = 100 / values.length
    const y = (value: number) => 100 - Math.min(1, value / TIME_AXIS_MAX) * 100
    let path = `M0,${y(values[0]).toFixed(2)}`
    values.forEach((value, index) => {
      const nextX = ((index + 1) * width).toFixed(2)
      path += ` H${nextX} V${y(values[index + 1] ?? value).toFixed(2)}`
    })
    return path
  }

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

  const history = showAllHistory ? attempts : attempts.slice(0, 8)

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

            {trendTab === 'accuracy' ? (
              <>
                <p className="mb-4 text-xs text-muted">Daily average accuracy · {monthLabel(trendYear, trendMonthNumber)}</p>
                <div className="flex gap-2">
                  <div className="flex w-10 shrink-0 flex-col justify-between pb-5 text-right text-[0.6rem] tabular-nums text-muted" aria-hidden="true">
                    <span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="relative h-44">
                      {[0, 25, 50, 75, 100].map((tick) => (
                        <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${tick}%` }} />
                      ))}
                      <div className="relative flex h-full items-end gap-px">
                        {dailyAccuracy.map(({ day, value, sessions }) => (
                          <div
                            key={day}
                            className="group relative flex h-full flex-1 items-end justify-center"
                            title={value === null
                              ? `Day ${day}: no sessions`
                              : `Day ${day}: ${value}% (${sessions.length} session${sessions.length === 1 ? '' : 's'})`}
                          >
                            {value !== null && (
                              <span className="pointer-events-none absolute -top-4 hidden rounded bg-surface px-1 text-[0.6rem] font-bold shadow group-hover:block">
                                {value}%
                              </span>
                            )}
                            <div
                              className={cn(
                                'w-full rounded-t-sm transition group-hover:opacity-100',
                                value === null
                                  ? 'bg-line/60'
                                  : value >= 75 ? 'bg-emerald-500 opacity-85' : value >= 50 ? 'bg-amber-500 opacity-85' : 'bg-rose-500 opacity-85',
                              )}
                              style={{ height: `${value === null ? 2 : Math.max(4, value)}%` }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-1 flex gap-px">
                      {dailyAccuracy.map(({ day }) => (
                        <span key={day} className="flex-1 text-center text-[0.5rem] tabular-nums text-muted">{day}</span>
                      ))}
                    </div>
                    <p className="mt-2 text-right text-[0.6rem] text-muted">Day of month</p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-3 text-[0.65rem] text-muted">
                  <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-sky-500/75" /> Overall study</span>
                  <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald-500/75" /> Practice time</span>
                  <span className="ml-auto">{monthTimerHours.toFixed(1)}h timer sessions</span>
                </div>
                <div className="flex gap-2">
                  <div className="flex w-10 shrink-0 flex-col justify-between pb-5 text-right text-[0.6rem] tabular-nums text-muted" aria-hidden="true">
                    <span>10h</span><span>8h</span><span>6h</span><span>4h</span><span>2h</span><span>0h</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="relative h-44 overflow-hidden">
                      {[0, 2, 4, 6, 8, 10].map((tick) => (
                        <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(tick / 10) * 100}%` }} />
                      ))}
                      <svg
                        className="absolute inset-0 size-full"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-label="Stepped area chart of study hours per day"
                      >
                        <path d={steppedArea(dailyTime.map((item) => item.overallHours))} fill="#0ea5e9" fillOpacity="0.28" stroke="none" />
                        <path
                          d={steppedLine(dailyTime.map((item) => item.overallHours))}
                          fill="none"
                          stroke="#0ea5e9"
                          strokeWidth="1.6"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path d={steppedArea(dailyTime.map((item) => item.practiceHours))} fill="#10b981" fillOpacity="0.22" stroke="none" />
                        <path
                          d={steppedLine(dailyTime.map((item) => item.practiceHours))}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="1.4"
                          strokeDasharray="4 3"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      <div className="absolute inset-0 flex">
                        {dailyTime.map(({ day, overallHours, practiceHours }) => (
                          <div
                            key={day}
                            className="h-full flex-1"
                            title={`Day ${day} · Overall ${overallHours.toFixed(2)}h · Practice ${practiceHours.toFixed(2)}h`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="mt-1 flex gap-px">
                      {dailyTime.map(({ day }) => (
                        <span key={day} className="flex-1 text-center text-[0.5rem] tabular-nums text-muted">{day}</span>
                      ))}
                    </div>
                    <p className="mt-2 text-right text-[0.6rem] text-muted">Day of month</p>
                  </div>
                </div>
              </>
            )}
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
                  const radius = 16
                  const circumference = 2 * Math.PI * radius
                  return (
                    <Link
                      key={item.id}
                      to={`/practice?program=${item.programId}&topic=${item.id}`}
                      title={`${item.name} · ${program(item.programId)?.code ?? ''} · ${unlocked ? `${mastery.accuracy}% accuracy from ${mastery.answered} answers` : 'Not started'}`}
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
                        {program(item.programId)?.code}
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
              {attempts.length > 8 && (
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => setShowAllHistory((value) => !value)}>
                  {showAllHistory ? 'Show less' : 'View all'}
                </button>
              )}
            </div>
            <div className="divide-y divide-line">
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
              <div className="scrollbar-thin max-h-80 divide-y divide-line overflow-y-auto">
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
    </div>
  )
}
