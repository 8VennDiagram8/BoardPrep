import { ArrowRight, BookOpenCheck, Check, Layers3, Timer } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { cn } from '../lib/utils'

type Mode = 'signin' | 'signup'

export function Auth() {
  const { user, loading, isDemoMode, signIn, signUp, continueAsGuest } = useAuth()
  const { catalog } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<Mode>(() => (params.get('mode') === 'signup' ? 'signup' : 'signin'))
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signupProgram, setSignupProgram] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg">
        <div className="flex flex-col items-center gap-3 text-muted">
          <span className="size-8 animate-spin rounded-full border-2 border-line border-t-brand-500" />
          <span className="text-sm">Preparing your reviewer…</span>
        </div>
      </div>
    )
  }

  if (user) return <Navigate to="/" replace />

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    if (mode === 'signup' && !signupProgram) {
      setError('Choose the program you want to review.')
      return
    }
    setBusy(true)
    const message =
      mode === 'signin'
        ? await signIn(email, password)
        : await signUp(email, password, name || email.split('@')[0], signupProgram)
    setBusy(false)
    if (message) {
      setError(message)
      return
    }
    if (mode === 'signup') {
      setNotice('Account created! Check your email for the verification link, then sign in.')
      setMode('signin')
    } else {
      navigate('/')
    }
  }

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-28 -top-28 size-96 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-20 size-96 rounded-full bg-cyan-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <img
            src="/images/studdi favicon.png"
            alt="Studdi logo"
            className="size-11 rounded-2xl object-cover shadow-lg"
          />
          <div>
            <p className="heading text-lg">Studdi</p>
            <p className="text-xs text-slate-400">Board Exam Reviewer</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <h1 className="heading text-4xl leading-tight xl:text-5xl">
            Pass the board exam, <span className="text-brand-300">one question at a time.</span>
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-slate-300">
            A focused reviewer with realistic practice questions, timed mock exams, flashcards and
            honest progress tracking — built for working engineers.
          </p>
          <ul className="mt-8 space-y-3 text-sm">
            {[
              [BookOpenCheck, 'Curated questions across every major subject'],
              [Timer, 'Timed mock exams that mirror the real thing'],
              [Layers3, 'Quick-review flashcards for weak topics'],
            ].map(([Icon, text], index) => {
              const ItemIcon = Icon as typeof BookOpenCheck
              return (
                <li key={index} className="flex items-center gap-3 text-slate-200">
                  <span className="grid size-8 place-items-center rounded-lg bg-white/10 text-brand-300">
                    <ItemIcon size={16} />
                  </span>
                  {text as string}
                </li>
              )
            })}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">
          © {new Date().getFullYear()} Studdi. Your progress stays yours.
        </p>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md animate-fade-up">
          <Link to="/" className="mb-6 inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink">
            <ArrowLeft size={14} /> Back to home
          </Link>
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <img
              src="/images/studdi favicon.png"
              alt="Studdi logo"
              className="size-10 rounded-xl object-cover"
            />
            <span className="heading text-lg">Studdi</span>
          </div>

          <h2 className="heading text-2xl text-ink">
            {mode === 'signin' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="mt-1.5 text-sm text-muted">
            {mode === 'signin'
              ? 'Sign in to continue where you left off.'
              : 'Start tracking your board exam preparation today.'}
          </p>

          <div className="mt-7 flex rounded-xl bg-bg-soft p-1">
            {(['signin', 'signup'] as Mode[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMode(item)
                  setError(null)
                  setNotice(null)
                }}
                className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                  mode === item
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {item === 'signin' ? 'Sign in' : 'Sign up'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'signup' && (
              <>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Full name</span>
                <input
                  className="input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Juan Dela Cruz"
                  autoComplete="name"
                  required
                />
              </label>
              <div>
                <span className="mb-2 block text-xs font-semibold text-muted">
                  Choose your program <span className="text-rose-500">*</span>
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {catalog.programs.map((program) => {
                    const selected = signupProgram === program.id
                    return (
                      <button
                        key={program.id}
                        type="button"
                        onClick={() => setSignupProgram(program.id)}
                        className={cn(
                          'rounded-xl border p-2.5 text-left text-xs transition',
                          selected
                            ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/15 dark:bg-brand-500/10'
                            : 'border-line bg-surface-2 hover:border-brand-300',
                        )}
                      >
                        <span className="block font-bold text-ink">{program.code}</span>
                        <span className="mt-0.5 block truncate text-[0.65rem] text-muted">
                          {program.shortName}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="mt-2 text-[0.7rem] leading-relaxed text-muted">
                  This will be the only program available on your account.
                </p>
              </div>
              </>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Email address</span>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Password</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 6 characters"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                minLength={6}
                required
              />
            </label>

            {error && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </p>
            )}
            {notice && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                {notice}
              </p>
            )}

            <button type="submit" className="btn btn-primary w-full" disabled={busy || isDemoMode}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
              {!busy && <ArrowRight size={16} />}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3 text-[0.7rem] font-semibold uppercase tracking-wider text-muted/70">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>

          <button
            type="button"
            className="btn btn-secondary w-full"
            onClick={() => {
              continueAsGuest()
              navigate('/')
            }}
          >
            <Check size={16} />
            Continue as guest
          </button>
          <p className="mt-3 text-center text-[0.7rem] text-muted">
            Guest progress is stored locally in this browser.
          </p>
        </div>
      </div>
    </div>
  )
}
