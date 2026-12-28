import { Bell, BellOff, CalendarPlus, CheckCheck, Clock3, Sparkles, Trash2, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
  clearNotificationLogs,
  getNotificationLogs,
  markAllNotificationLogsRead,
  markNotificationLogRead,
  subscribeNotificationLogs,
  type NotificationKind,
  type NotificationLogEntry,
} from '../lib/notifications'
import { cn } from '../lib/utils'

const KIND_STYLES: Record<NotificationKind, { tile: string; icon: typeof Bell }> = {
  task: { tile: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300', icon: CheckCheck },
  event: { tile: 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300', icon: CalendarPlus },
  daily: { tile: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300', icon: Sparkles },
  idle: { tile: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300', icon: Clock3 },
  test: { tile: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300', icon: Zap },
  push: { tile: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300', icon: Bell },
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(diff) || diff < 60_000) return 'Just now'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days}d ago` : new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
}

/** Header bell with a scrollable history of foreground and push notifications. */
export function NotificationBell() {
  const { user } = useAuth()
  const userId = user?.id ?? 'anonymous'
  const navigate = useNavigate()
  const [entries, setEntries] = useState<NotificationLogEntry[]>(() => getNotificationLogs(userId))
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setEntries(getNotificationLogs(userId))
    setOpen(false)
    return subscribeNotificationLogs(userId, setEntries)
  }, [userId])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const unread = entries.filter((entry) => !entry.read).length

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="btn btn-secondary relative size-9 !px-0"
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications"
      >
        <Bell size={17} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[0.6rem] font-bold leading-4 text-white ring-2 ring-bg">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="animate-pop-in fixed left-1/2 top-[4.25rem] z-40 flex w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:translate-x-0">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
            <p className="heading text-sm">
              Notifications
              {unread > 0 && <span className="ml-2 text-xs font-semibold text-brand-600 dark:text-brand-400">{unread} new</span>}
            </p>
            <div className="flex items-center gap-1">
              {unread > 0 && (
                <button
                  type="button"
                  onClick={() => markAllNotificationLogsRead(userId)}
                  className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
                  title="Mark all as read"
                >
                  <CheckCheck size={13} /> Read all
                </button>
              )}
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={() => clearNotificationLogs(userId)}
                  className="btn btn-ghost size-7 !px-0"
                  title="Clear notifications"
                  aria-label="Clear notifications"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="scrollbar-thin max-h-[min(60vh,22rem)] min-h-24 overflow-y-auto overscroll-contain p-2">
            {entries.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
                <BellOff size={22} className="text-muted/60" />
                <p className="text-xs font-semibold text-ink">No notifications yet</p>
                <p className="text-[0.7rem] text-muted">Task, event and study reminders will appear here.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {entries.map((entry) => {
                  const style = KIND_STYLES[entry.kind] ?? KIND_STYLES.push
                  const Icon = style.icon
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        if (!entry.read) markNotificationLogRead(userId, entry.id)
                        setOpen(false)
                        if (entry.url) navigate(entry.url)
                      }}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-xl p-2.5 text-left transition hover:bg-surface-2',
                        !entry.read && 'bg-brand-50/50 dark:bg-brand-500/10',
                      )}
                    >
                      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', style.tile)}>
                        <Icon size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-ink">{entry.title}</span>
                          {!entry.read && <span className="size-1.5 shrink-0 rounded-full bg-brand-500" />}
                        </span>
                        <span className="mt-0.5 block text-[0.7rem] leading-snug text-muted">{entry.body}</span>
                        <span className="mt-1 block text-[0.62rem] font-medium text-muted/70">
                          {relativeTime(entry.createdAt)}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
