import { Check, Pause, Play, Square, Timer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import type { WeeklyStudyTargets } from '../lib/types'
import { cn, formatDuration, localDateKey } from '../lib/utils'

const WEEK_DAYS = [
  { index: 1, label: 'Monday', short: 'Mon' },
  { index: 2, label: 'Tuesday', short: 'Tue' },
  { index: 3, label: 'Wednesday', short: 'Wed' },
  { index: 4, label: 'Thursday', short: 'Thu' },
  { index: 5, label: 'Friday', short: 'Fri' },
  { index: 6, label: 'Saturday', short: 'Sat' },
  { index: 0, label: 'Sunday', short: 'Sun' },
]

function formatElapsed(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
}

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest}m`
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}

export function StudyTimer() {
  const { studyTargets, studySessions, setStudyTargets, logStudySession } = useApp()
  const [open, setOpen] = useState(false)
  const [targets, setTargets] = useState<WeeklyStudyTargets>(studyTargets)
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [accumulatedSeconds, setAccumulatedSeconds] = useState(0)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [justLogged, setJustLogged] = useState<number | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTargets(studyTargets)
  }, [studyTargets])

  useEffect(() => {
    if (!running || paused) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [running, paused])

  useEffect(() => {
    if (!open) return
    function onMouseDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const elapsedSeconds = accumulatedSeconds + (running && !paused ? Math.floor((now - startedAt) / 1000) : 0)
  const todayKey = localDateKey(new Date().toISOString())
  const todayWeekday = new Date().getDay()
  const todayTargetMinutes = targets[todayWeekday] ?? 0
  const todayLoggedSeconds = studySessions
    .filter((session) => session.date === todayKey)
    .reduce((sum, session) => sum + session.durationSeconds, 0)

  function updateTarget(day: number, hours: string) {
    const parsed = Number(hours)
    const minutes = Number.isFinite(parsed) ? Math.max(0, Math.min(24 * 60, Math.round(parsed * 60))) : 0
    setTargets((current) => ({ ...current, [day]: minutes }))
  }

  function proceed() {
    setStudyTargets(targets)
    setJustLogged(null)
    setAccumulatedSeconds(0)
    setStartedAt(Date.now())
    setNow(Date.now())
    setPaused(false)
    setRunning(true)
  }

  function pauseOrResume() {
    if (!running) return
    if (paused) {
      setStartedAt(Date.now())
      setNow(Date.now())
      setPaused(false)
    } else {
      setAccumulatedSeconds(elapsedSeconds)
      setPaused(true)
    }
  }

  function finish() {
    const finalSeconds = accumulatedSeconds + (paused ? 0 : Math.floor((Date.now() - startedAt) / 1000))
    if (finalSeconds >= 1) {
      logStudySession({ date: todayKey, durationSeconds: finalSeconds, note: '' })
    }
    setJustLogged(finalSeconds)
    setRunning(false)
    setPaused(false)
    setAccumulatedSeconds(0)
  }

  function startAgain() {
    setJustLogged(null)
    setAccumulatedSeconds(0)
    setStartedAt(Date.now())
    setNow(Date.now())
    setPaused(false)
    setRunning(true)
  }

  const weeklyTotal = WEEK_DAYS.reduce((sum, day) => sum + (targets[day.index] ?? 0), 0)

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        className={cn(
          'btn btn-primary w-20 justify-center !px-1 !text-xs sm:w-36 sm:!px-2 sm:!text-sm',
          running && !paused && '!bg-emerald-600 hover:!bg-emerald-700',
          running && paused && '!bg-amber-600 hover:!bg-amber-700',
        )}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        title={running ? (paused ? 'Study timer paused' : 'Study timer running') : 'Start study'}
      >
        {running && paused ? <Pause size={15} className="shrink-0" /> : <Timer size={15} className="shrink-0" />}
        {running ? (
          <span className="tabular-nums">{formatElapsed(elapsedSeconds)}</span>
        ) : (
          <>
            <span className="hidden sm:inline">Start study</span>
            <span className="sm:hidden">Study</span>
          </>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-1rem)] rounded-2xl border border-line bg-surface p-4 shadow-2xl sm:w-80">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="heading flex items-center gap-2 text-sm">
                <Timer size={16} className="text-brand-500" /> Study timer
              </h3>
              <p className="mt-0.5 text-[0.7rem] text-muted">Focus time, separate from practice exams</p>
            </div>
            <button type="button" className="btn btn-ghost size-7 !px-0" onClick={() => setOpen(false)} aria-label="Close">
              <X size={15} />
            </button>
          </div>

          {running ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-line bg-surface-2 py-5 text-center">
                <p className={cn('text-3xl font-bold tabular-nums', paused ? 'text-muted' : 'text-brand-600 dark:text-brand-400')}>
                  {formatElapsed(elapsedSeconds)}
                </p>
                <p className="mt-1 text-[0.7rem] text-muted">
                  Today: {formatDuration(todayLoggedSeconds + elapsedSeconds)} / {formatMinutes(todayTargetMinutes)} target
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary flex-1 !text-xs" onClick={pauseOrResume}>
                  {paused ? <Play size={14} /> : <Pause size={14} />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button type="button" className="btn btn-primary flex-1 !text-xs" onClick={finish}>
                  <Square size={14} /> Finish
                </button>
              </div>
            </div>
          ) : justLogged !== null ? (
            <div className="space-y-3 text-center">
              <div className="grid size-10 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                <Check size={20} />
              </div>
              <div>
                <p className="text-sm font-bold">Session logged</p>
                <p className="text-xs text-muted">
                  {justLogged >= 1 ? `${formatDuration(justLogged)} recorded on today's calendar.` : 'No time elapsed to log.'}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary flex-1 !text-xs" onClick={() => setOpen(false)}>Close</button>
                <button type="button" className="btn btn-primary flex-1 !text-xs" onClick={startAgain}>
                  <Play size={14} /> Start again
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-muted">Daily study targets (hours)</p>
              <div className="space-y-1.5">
                {WEEK_DAYS.map((day) => (
                  <label key={day.index} className="flex items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-xs">
                    <span className="w-20 font-medium">{day.label}</span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-[0.65rem] text-muted">At least</span>
                      <input
                        className="input !w-20 !py-1 !text-right !text-xs tabular-nums"
                        type="number"
                        min="0"
                        max="24"
                        step="0.5"
                        value={(targets[day.index] ?? 0) / 60}
                        onChange={(event) => updateTarget(day.index, event.target.value)}
                      />
                      <span className="text-[0.65rem] text-muted">hrs</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-right text-[0.65rem] text-muted">Weekly target: {formatMinutes(weeklyTotal)}</p>
              <button type="button" className="btn btn-primary w-full !text-xs" onClick={proceed}>
                <Play size={14} /> Proceed
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
