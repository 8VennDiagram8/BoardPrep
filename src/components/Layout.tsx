import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  BookOpen,
  GraduationCap,
  Layers3,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  NotebookPen,
  Quote,
  Settings2,
  Target,
  Users,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { usePresence } from '../context/PresenceContext'
import { GUEST_LOCKED_MESSAGE } from '../lib/constants'
import { dailyQuote } from '../lib/quotes'
import { cn } from '../lib/utils'
import { ReminderWatcher } from './ReminderWatcher'
import { StudyTimer } from './StudyTimer'
import { Avatar, ThemeToggle, accentStyles } from './ui'

const mainNav = [
  { to: '/', label: 'Dashboard', icon: BarChart3, end: true },
  { to: '/programs', label: 'Programs', icon: BookOpen, end: false },
  { to: '/practice', label: 'Practice', icon: Target, end: false },
  { to: '/flashcards', label: 'Flashcards', icon: Layers3, end: false },
  { to: '/organize', label: 'Organize', icon: CalendarDays, end: false },
  { to: '/questions', label: 'Question Bank', icon: WandSparkles, end: false },
  { to: '/notes', label: 'Notes', icon: NotebookPen, end: false },
  { to: '/progress', label: 'Progress', icon: GraduationCap, end: false },
]

function SidebarContent({ onNavigate, isDrawer = false }: { onNavigate?: () => void; isDrawer?: boolean }) {
  const { catalog, isProgramAvailable, isGuest } = useApp()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()

  return (
    <div className={isDrawer ? 'min-h-full' : 'flex h-full flex-col'}>
      <div className="flex items-center gap-2.5 px-5 py-5">
        <img
          src="/images/studdi favicon.png"
          alt="Studdi logo"
          className="size-10 shrink-0 rounded-xl object-cover shadow-lg shadow-brand-600/20"
        />
        <div className="min-w-0">
          <p className="heading truncate text-base leading-tight text-ink">Studdi</p>
          <p className="text-[0.68rem] font-medium text-muted">Exam reviewer</p>
        </div>
      </div>

      <nav className={cn(
        'scrollbar-thin px-3 pb-4',
        isDrawer ? 'overflow-visible' : 'flex-1 overflow-y-auto overscroll-contain',
      )}>
        <p className="px-3 pb-2 pt-3 text-[0.65rem] font-bold uppercase tracking-[0.16em] text-muted/70">
          Study
        </p>
        <ul className="space-y-1">
          {mainNav.map(({ to, label, icon: Icon, end }) => {
            const disabled = isGuest && ['/practice', '/flashcards', '/questions', '/notes'].includes(to)
            return (
            <li key={to}>
              {disabled ? (
                <div
                  title={GUEST_LOCKED_MESSAGE}
                  className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-muted/60"
                >
                  <Icon size={18} strokeWidth={2} />
                  {label}
                  <Lock size={13} className="ml-auto shrink-0" />
                </div>
              ) : (
              <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
                      : 'text-muted hover:bg-surface-2 hover:text-ink',
                  )
                }
              >
                <Icon size={18} strokeWidth={2} />
                {label}
              </NavLink>
              )}
            </li>
            )
          })}
        </ul>

        <p className="px-3 pb-2 pt-6 text-[0.65rem] font-bold uppercase tracking-[0.16em] text-muted/70">
          Your programs
        </p>
        <ul className="space-y-1">
          {catalog.programs.map((program) => {
            const styles = accentStyles[program.accent]
            const unlocked = isProgramAvailable(program.id)
            return (
              <li key={program.id}>
                {unlocked ? (
                  <NavLink
                    to={`/programs/${program.id}`}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                        isActive
                          ? 'bg-surface-2 text-ink'
                          : 'text-muted hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    <span className={cn('grid size-7 place-items-center rounded-lg text-sm', styles.tile)}>
                      {program.glyph}
                    </span>
                    <span className="truncate">{program.code}</span>
                  </NavLink>
                ) : (
                  <div className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-muted/60">
                    <span className={cn('grid size-7 place-items-center rounded-lg text-sm opacity-50', styles.tile)}>
                      {program.glyph}
                    </span>
                    <span className="truncate">{program.code}</span>
                    <Lock size={13} className="ml-auto shrink-0" />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="border-t border-line p-3">
        <NavLink
          to="/settings"
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
              isActive
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
                : 'text-muted hover:bg-surface-2 hover:text-ink',
            )
          }
        >
          <Settings2 size={18} />
          Settings
        </NavLink>
        <NavLink
          to="/feedback"
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
              isActive
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
                : 'text-muted hover:bg-surface-2 hover:text-ink',
            )
          }
        >
          <MessageSquare size={18} />
          Feedback
        </NavLink>
        <div className="flex items-center gap-2.5 rounded-xl bg-surface-2 p-2.5">
          <Avatar name={user?.name ?? 'Guest'} size={34} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-ink">{user?.name ?? 'Guest'}</p>
            <p className="truncate text-[0.65rem] text-muted">
              {user?.isGuest ? 'Demo mode' : user?.email || 'Signed in'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onNavigate?.()
              void signOut().then(() => navigate('/auth'))
            }}
            className="btn btn-ghost size-8 !px-0"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

export function Layout() {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [showOnline, setShowOnline] = useState(false)
  const { examDates, program, catalog, isAdmin, isGuest } = useApp()
  const onlineUsers = usePresence()
  const location = useLocation()

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])

  // While the mobile drawer is open, lock the page behind it so overscrolling
  // inside the sidebar never chains to the in-app page.
  useEffect(() => {
    if (!drawerOpen) return
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.documentElement.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overscrollBehavior = 'none'
    return () => {
      document.body.style.overflow = previousOverflow
      document.documentElement.style.overscrollBehavior = previousOverscroll
    }
  }, [drawerOpen])

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  const nextExam = examDates
    .filter((item) => new Date(item.date).getTime() > now)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  const remaining = nextExam ? Math.max(0, new Date(nextExam.date).getTime() - now) : 0
  const days = Math.floor(remaining / 86_400_000)
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000)
  const minutes = Math.floor((remaining % 3_600_000) / 60_000)
  const countdownLabel = `${days}d ${hours.toString().padStart(2, '0')}h ${minutes.toString().padStart(2, '0')}m`

  return (
    <div className="min-h-screen bg-bg">
      <ReminderWatcher />
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-line bg-surface lg:block">
        <SidebarContent />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 overscroll-none lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
          />
          <aside className="scrollbar-thin animate-pop-in absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto overscroll-contain border-r border-line bg-surface shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="btn btn-ghost absolute right-3 top-4 z-10 size-8 !px-0"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
            <SidebarContent isDrawer onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-col lg:pl-60">
        <header className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-bg/95 px-3 backdrop-blur-xl sm:px-6 lg:left-60 lg:px-8">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="btn btn-secondary size-9 !px-0 lg:hidden"
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <img
                src="/images/studdi favicon.png"
                alt="Studdi"
                className="size-8 rounded-lg object-cover"
              />
              <span className="heading hidden text-sm sm:inline">Studdi</span>
            </div>
            <span className="hidden items-center gap-2 text-xs font-medium italic text-muted lg:flex">
              <Quote size={15} className="shrink-0 text-brand-500" />
              {dailyQuote().text}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {nextExam && (
              <NavLink
                to="/"
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-[0.65rem] font-semibold sm:gap-2 sm:px-2.5 sm:text-xs"
                title={`Next ${program(nextExam.programId)?.code} exam`}
              >
                <CalendarClock size={14} className="shrink-0 text-brand-500" />
                <span className="hidden text-muted sm:inline">{program(nextExam.programId)?.code}</span>
                <span className="whitespace-nowrap font-mono tabular-nums text-brand-600 dark:text-brand-400">
                  {countdownLabel}
                </span>
              </NavLink>
            )}
            {isAdmin ? (
              <div className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setShowOnline((value) => !value)}
                  className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-semibold hover:border-brand-300"
                  title="See who is online"
                >
                  <span className="relative flex size-2">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                  </span>
                  <Users size={15} className="text-brand-500" />
                  <span className="text-muted">Online</span>
                  <span className="tabular-nums text-ink">{onlineUsers.length}</span>
                </button>
                {showOnline && (
                  <div className="absolute right-0 top-full z-40 mt-2 w-64 rounded-xl border border-line bg-surface p-3 shadow-xl">
                    <p className="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-muted">
                      Online now · {onlineUsers.length}
                    </p>
                    <div className="scrollbar-thin max-h-64 space-y-1 overflow-y-auto">
                      {onlineUsers.map((online) => (
                        <div key={online.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                          <Avatar name={online.name} size={28} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-ink">
                              {online.name}
                              {online.isAdmin && (
                                <span className="ml-1 text-[0.6rem] font-bold text-brand-600">ADMIN</span>
                              )}
                            </p>
                            <p className="truncate text-[0.65rem] text-muted">
                              {online.isGuest
                                ? 'Guest'
                                : catalog.programs.find((item) => item.id === online.programId)?.code ?? 'All programs'}
                            </p>
                          </div>
                          <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span
                className="hidden items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-semibold md:inline-flex"
                title="Users currently online"
              >
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                </span>
                <Users size={15} className="text-brand-500" />
                <span className="text-muted">Online</span>
                <span className="tabular-nums text-ink">{onlineUsers.length}</span>
              </span>
            )}
            <ThemeToggle />
            <NavLink to="/settings" className="btn btn-ghost hidden size-9 !px-0 sm:inline-flex" title="Settings">
              <Settings2 size={17} />
            </NavLink>
            {isGuest ? (
              <span
                title={GUEST_LOCKED_MESSAGE}
                className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-semibold text-muted"
              >
                <Lock size={14} /> <span className="hidden sm:inline">View only</span>
              </span>
            ) : (
              <StudyTimer />
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-7 pt-20 sm:px-6 lg:px-8 lg:py-9">
          <Outlet />
        </main>

        <footer className="border-t border-line px-6 py-4 text-center text-[0.7rem] text-muted">
          Studdi · Study with purpose. Review responsibly.
        </footer>
      </div>
    </div>
  )
}
