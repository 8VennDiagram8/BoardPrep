import { Bell, BellRing, CalendarClock, Check, Download, Layers3, Moon, Plus, Send, ShieldCheck, Smartphone, Sun, Trash2, UserRound } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { SourceTextbooksSection } from '../components/SourceTextbookPicker'
import { Badge, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import {
  disableBackgroundPush,
  enableBackgroundPush,
  isPushSupported,
  isStandalonePwa,
  sendTestPush,
} from '../lib/push'
import type { ProgramId } from '../lib/types'
import { cn } from '../lib/utils'

function Toggle({ checked, onChange, label, description }: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description: string
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-line bg-surface-2 p-4 text-left transition hover:border-brand-300"
    >
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors',
          checked ? 'bg-brand-600' : 'bg-line',
        )}
      >
        <span className={cn(
          'size-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0',
        )} />
      </span>
    </button>
  )
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors',
        checked ? 'bg-brand-600' : 'bg-line',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      />
    </button>
  )
}

function LeadTimeInput({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const [unit, setUnit] = useState<'minutes' | 'hours'>(minutes >= 60 && minutes % 60 === 0 ? 'hours' : 'minutes')
  const value = unit === 'hours' ? minutes / 60 : minutes
  return (
    <span className="flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
      <input
        className="input !w-16 !py-1 !text-right !text-xs tabular-nums"
        type="number"
        min="1"
        max={unit === 'hours' ? 24 : 1440}
        value={value}
        onChange={(event) => {
          const next = Math.max(1, Number(event.target.value) || 1)
          onChange(unit === 'hours' ? next * 60 : next)
        }}
        aria-label="Reminder lead time"
      />
      <select
        className="input !w-20 !py-1 !text-xs"
        value={unit}
        onChange={(event) => setUnit(event.target.value as 'minutes' | 'hours')}
        aria-label="Lead time unit"
      >
        <option value="minutes">min</option>
        <option value="hours">hours</option>
      </select>
    </span>
  )
}

export function Settings() {
  const { user, isDemoMode, updateName } = useAuth()
  const {
    settings,
    updateSettings,
    attempts,
    clearProgress,
    catalog,
    availablePrograms,
    examDates,
    addExamDate,
    removeExamDate,
  } = useApp()
  const [name, setName] = useState(user?.name ?? '')
  const [saved, setSaved] = useState(false)
  const [examProgram, setExamProgram] = useState<ProgramId>(() => availablePrograms[0]?.id ?? 'ecele')
  const [examLabel, setExamLabel] = useState('')
  const [examDate, setExamDate] = useState('')
  const [examError, setExamError] = useState<string | null>(null)
  const [examBusy, setExamBusy] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  )
  const [pushConfigured, setPushConfigured] = useState<boolean | null>(null)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMessage, setPushMessage] = useState<string | null>(null)
  const isIos = typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const response = await fetch('/api/push?action=config')
        const config = (await response.json()) as { configured?: boolean }
        if (active) setPushConfigured(Boolean(config.configured))
      } catch {
        if (active) setPushConfigured(false)
      }
      if (isPushSupported()) {
        const registration = await navigator.serviceWorker.getRegistration()
        const subscription = await registration?.pushManager.getSubscription().catch(() => null)
        if (active) setPushEnabled(Boolean(subscription))
      }
    })()
    return () => { active = false }
  }, [])

  async function requestNotifications() {
    if (!isPushSupported()) return
    // One user gesture grants permission and registers Web Push when configured.
    const result = await enableBackgroundPush()
    setNotificationPermission(Notification.permission)
    setPushEnabled(result.ok)
    if (result.ok) {
      setPushMessage('Background notifications are on — reminders arrive even when Studdi is closed.')
    }
  }

  async function toggleBackgroundPush() {
    setPushBusy(true)
    setPushMessage(null)
    if (pushEnabled) {
      await disableBackgroundPush()
      setPushEnabled(false)
      setPushMessage('Background notifications turned off on this device.')
    } else {
      const result = await enableBackgroundPush()
      setPushEnabled(result.ok)
      if (isPushSupported()) setNotificationPermission(Notification.permission)
      setPushMessage(result.ok
        ? 'Background notifications are on — reminders arrive even when Studdi is closed.'
        : result.reason ?? 'Could not enable background notifications.')
    }
    setPushBusy(false)
  }

  async function handleTestPush() {
    setPushBusy(true)
    setPushMessage(null)
    const result = await sendTestPush()
    setPushMessage(result.ok
      ? 'Test notification sent. Check your device’s notification shade.'
      : result.reason ?? 'Could not send the test notification.')
    setPushBusy(false)
  }

  function saveProfile(event: FormEvent) {
    event.preventDefault()
    updateName(name)
    setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }

  async function addExam(event: FormEvent) {
    event.preventDefault()
    setExamError(null)
    if (!examDate) {
      setExamError('Choose a date and time.')
      return
    }
    if (new Date(examDate).getTime() <= Date.now()) {
      setExamError('Choose a future date and time.')
      return
    }
    setExamBusy(true)
    await addExamDate({ programId: examProgram, label: examLabel, date: examDate })
    setExamBusy(false)
    setExamLabel('')
    setExamDate('')
  }

  function exportProgress() {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile: { name: user?.name, email: user?.email },
      attempts,
      catalogCounts: {
        programs: catalog.programs.length,
        questions: catalog.questions.length,
        flashcards: catalog.flashcards.length,
      },
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `studdi-progress-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        description="Tune your review sessions and manage your saved data."
      />

      <div className="space-y-6">
        {/* Profile */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              <UserRound size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Profile</h2>
              <p className="text-xs text-muted">How your name appears across Studdi.</p>
            </div>
          </div>
          <form onSubmit={saveProfile} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Display name</span>
              <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" />
            </label>
            <button type="submit" className="btn btn-primary sm:mb-0">
              {saved ? <><Check size={16} /> Saved</> : 'Save changes'}
            </button>
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{user?.email || 'No email — guest session'}</span>
            {user?.isGuest ? <Badge tone="warning">Guest</Badge> : <Badge tone="success">Signed in</Badge>}
            {isDemoMode && <Badge tone="brand">Demo mode</Badge>}
          </div>
        </section>

        {/* Default program */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              <Layers3 size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Default program</h2>
              <p className="text-xs text-muted">Choose which program is ordered first and preselected across the app.</p>
            </div>
          </div>
          <label className="block max-w-sm">
            <span className="mb-1.5 block text-xs font-semibold text-muted">Program order</span>
            <select
              className="input"
              value={settings.defaultProgramId ?? ''}
              onChange={(event) => updateSettings({ defaultProgramId: (event.target.value || null) as ProgramId | null })}
            >
              <option value="">Automatic (original order)</option>
              {availablePrograms.map((item) => (
                <option key={item.id} value={item.id}>{item.code} — {item.shortName}</option>
              ))}
            </select>
          </label>
        </section>

        {/* Source textbooks */}
        <section id="source-textbooks" className="card scroll-mt-24 p-5 sm:p-6">
          <SourceTextbooksSection />
        </section>

        {/* Exam date */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
              <CalendarClock size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Exam date</h2>
              <p className="text-xs text-muted">Add your exam date to see a live countdown on the dashboard.</p>
            </div>
          </div>

          <form onSubmit={addExam} className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Program</span>
              <select className="input" value={examProgram} onChange={(event) => setExamProgram(event.target.value as ProgramId)}>
                {availablePrograms.map((item) => (
                  <option key={item.id} value={item.id}>{item.code} — {item.shortName}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Label (optional)</span>
              <input
                className="input"
                value={examLabel}
                onChange={(event) => setExamLabel(event.target.value)}
                placeholder="e.g. March 2027 exam"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Date and time</span>
              <input
                className="input"
                type="datetime-local"
                value={examDate}
                onChange={(event) => setExamDate(event.target.value)}
              />
            </label>
            {examError && (
              <p className="sm:col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                {examError}
              </p>
            )}
            <button type="submit" className="btn btn-primary sm:col-span-2" disabled={examBusy}>
              <Plus size={16} /> {examBusy ? 'Adding…' : 'Add exam date'}
            </button>
          </form>

          {examDates.length > 0 && (
            <div className="mt-5 divide-y divide-line border-t border-line">
              {examDates.map((item) => {
                const days = Math.ceil((new Date(item.date).getTime() - Date.now()) / 86_400_000)
                const itemProgram = catalog.programs.find((program) => program.id === item.programId)
                return (
                  <div key={item.id} className="flex items-center gap-3 py-3">
                    <Badge tone="brand">{itemProgram?.code}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {item.label || `${itemProgram?.shortName} exam`}
                      </p>
                      <p className="text-xs text-muted">
                        {new Intl.DateTimeFormat('en-PH', {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        }).format(new Date(item.date))}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-brand-600 dark:text-brand-400">
                      {days > 0 ? `${days} days left` : days === 0 ? 'Today' : 'Passed'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeExamDate(item.id)}
                      className="btn btn-ghost size-8 !px-0"
                      title="Remove exam date"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Study preferences */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
              <ShieldCheck size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Study preferences</h2>
              <p className="text-xs text-muted">Applies to new sessions.</p>
            </div>
          </div>
          <div className="space-y-3">
            <Toggle
              checked={settings.instantFeedback}
              onChange={(value) => updateSettings({ instantFeedback: value })}
              label="Instant feedback in practice"
              description="Show whether an answer is correct and its explanation right away. Mock exams always hide feedback until the end."
            />
            <label className="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface-2 p-4">
              <span>
                <span className="block text-sm font-semibold">Mock exam duration</span>
                <span className="mt-0.5 block text-xs text-muted">Countdown timer for timed exams.</span>
              </span>
              <select
                className="input !w-auto !py-1.5 !text-xs"
                value={settings.examMinutes}
                onChange={(event) => updateSettings({ examMinutes: Number(event.target.value) })}
              >
                {[15, 30, 45, 60, 90].map((minutes) => (
                  <option key={minutes} value={minutes}>{minutes} min</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* Notifications */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
              <BellRing size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Notifications</h2>
            </div>
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
            <p className="text-xs text-muted">
              Notification permission:{' '}
              <span className="font-semibold text-ink">
                {notificationPermission === 'granted'
                  ? 'enabled'
                  : notificationPermission === 'denied'
                    ? 'blocked in browser settings'
                    : notificationPermission === 'unsupported'
                      ? 'not supported'
                      : 'not enabled yet'}
              </span>
            </p>
            {notificationPermission === 'default' && (
              <button type="button" className="btn btn-secondary !text-xs" onClick={() => void requestNotifications()}>
                <Bell size={14} /> Enable notifications
              </button>
            )}
          </div>

          {/* Background Web Push */}
          <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <Smartphone size={18} className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-400" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    Background push notifications
                    {pushEnabled ? <Badge tone="success">On this device</Badge> : <Badge tone="neutral">Off</Badge>}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Uses Web Push to deliver the reminders enabled below — task, event & activity, and daily study —
                    even after you close the app or leave it in the background. Lead times and the daily study time
                    come from these settings. Requires being signed in with cloud sync.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {pushEnabled && (
                  <button
                    type="button"
                    className="btn btn-secondary !text-xs"
                    disabled={pushBusy}
                    onClick={() => void handleTestPush()}
                  >
                    <Send size={13} /> Send test
                  </button>
                )}
                <button
                  type="button"
                  className={cn('!text-xs', pushEnabled ? 'btn-secondary' : 'btn-primary')}
                  disabled={pushBusy || !isPushSupported() || (user?.isGuest ?? false)}
                  onClick={() => void toggleBackgroundPush()}
                >
                  {pushEnabled ? 'Turn off' : 'Enable background push'}
                </button>
              </div>
            </div>
            {isIos && !isStandalonePwa() && (
              <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-[0.7rem] leading-relaxed text-muted">
                On iPhone, open Studdi in Safari and choose <strong>Share → Add to Home Screen</strong>, then open the
                installed app before enabling background push (requires iOS 16.4+).
              </p>
            )}
            {notificationPermission === 'denied' && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[0.7rem] text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                Notifications are blocked in your browser settings. Unblock them for this site to receive push reminders.
              </p>
            )}
            {pushConfigured === false && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[0.7rem] text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                Background push is not configured on this deployment yet. Set VAPID keys and run migration 022 to enable it.
              </p>
            )}
            {pushMessage && <p className="mt-3 text-xs font-medium text-brand-700 dark:text-brand-300">{pushMessage}</p>}
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-semibold">Task reminders</span>
                  <span className="mt-0.5 block text-xs text-muted">Send a notification for tasks X minutes/hours from their scheduled time.</span>
                </span>
                <Switch
                  checked={settings.notifyTasks}
                  onChange={(value) => updateSettings({ notifyTasks: value })}
                  label="Task reminders"
                />
              </div>
              <div className={cn('mt-3 flex flex-wrap items-center gap-2 text-xs text-muted', !settings.notifyTasks && 'opacity-50')}>
                <span>Remind me</span>
                <LeadTimeInput
                  minutes={settings.taskLeadMinutes}
                  onChange={(minutes) => updateSettings({ taskLeadMinutes: minutes })}
                />
                <span>before a task is due.</span>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-semibold">Event & activity reminders</span>
                  <span className="mt-0.5 block text-xs text-muted">Send a notification for upcoming events/activities X minutes/hours from their scheduled time.</span>
                </span>
                <Switch
                  checked={settings.notifyEvents}
                  onChange={(value) => updateSettings({ notifyEvents: value })}
                  label="Event reminders"
                />
              </div>
              <div className={cn('mt-3 flex flex-wrap items-center gap-2 text-xs text-muted', !settings.notifyEvents && 'opacity-50')}>
                <span>Remind me</span>
                <LeadTimeInput
                  minutes={settings.eventLeadMinutes}
                  onChange={(minutes) => updateSettings({ eventLeadMinutes: minutes })}
                />
                <span>before an event starts.</span>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-semibold">Daily study reminder</span>
                  <span className="mt-0.5 block text-xs text-muted">Nudge me to study every day at a set time, or when I’ve been idle.</span>
                </span>
                <Switch
                  checked={settings.notifyDailyStudy}
                  onChange={(value) => updateSettings({ notifyDailyStudy: value })}
                  label="Daily study reminder"
                />
              </div>
              <div className={cn('mt-3 flex flex-wrap items-center gap-2 text-xs text-muted', !settings.notifyDailyStudy && 'opacity-50')}>
                <span>Every day at</span>
                <input
                  className="input !w-28 !py-1 !text-xs"
                  type="time"
                  value={settings.dailyStudyTime}
                  onChange={(event) => updateSettings({ dailyStudyTime: event.target.value })}
                  aria-label="Daily study reminder time"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="flex items-center gap-2 text-xs text-muted">
                  <Switch
                    checked={settings.notifyIdle}
                    onChange={(value) => updateSettings({ notifyIdle: value })}
                    label="Idle reminder"
                  />
                  Also remind me while the app is open and idle for
                  <input
                    className="input !w-16 !py-1 !text-right !text-xs tabular-nums"
                    type="number"
                    min="5"
                    max="240"
                    value={settings.idleMinutes}
                    onChange={(event) => updateSettings({ idleMinutes: Math.max(5, Number(event.target.value) || 5) })}
                    aria-label="Idle minutes"
                  />
                  minutes
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Appearance */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300">
              {settings.theme === 'dark' ? <Moon size={19} /> : <Sun size={19} />}
            </span>
            <div>
              <h2 className="heading text-base">Appearance</h2>
              <p className="text-xs text-muted">Choose the theme that’s easiest on your eyes.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['light', 'dark'] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                onClick={() => updateSettings({ theme })}
                className={cn(
                  'flex items-center justify-center gap-2 rounded-xl border p-4 text-sm font-semibold capitalize transition',
                  settings.theme === theme
                    ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
                    : 'border-line bg-surface-2 text-muted hover:border-brand-300',
                )}
              >
                {theme === 'light' ? <Sun size={17} /> : <Moon size={17} />}
                {theme}
              </button>
            ))}
          </div>
          <div className="mt-3">
            <Toggle
              checked={settings.timeFormat24}
              onChange={(value) => updateSettings({ timeFormat24: value })}
              label="24-hour time format"
              description={`Show times as ${settings.timeFormat24 ? '13:30' : '1:30 PM'} across tasks, events and schedules.`}
            />
          </div>
        </section>

        {/* Data */}
        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
              <Download size={19} />
            </span>
            <div>
              <h2 className="heading text-base">Your data</h2>
              <p className="text-xs text-muted">{attempts.length} saved sessions in this workspace.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-secondary" onClick={exportProgress}>
              <Download size={16} /> Export progress (JSON)
            </button>
            <button
              type="button"
              className="btn btn-secondary !text-rose-600 dark:!text-rose-400"
              onClick={() => {
                if (window.confirm('Delete all saved attempts? This cannot be undone.')) void clearProgress()
              }}
            >
              <Trash2 size={16} /> Clear all attempts
            </button>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            {isDemoMode
              ? 'Demo mode stores progress in this browser only. Sign in to sync across devices.'
              : 'Your progress syncs across devices when you’re signed in.'}
          </p>
        </section>
      </div>
    </div>
  )
}
