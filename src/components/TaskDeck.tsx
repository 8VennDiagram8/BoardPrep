import { Check, Clock3, Trash2 } from 'lucide-react'
import type { StudyTask } from '../lib/types'
import { cn, formatTime, taskDisplayDate } from '../lib/utils'
import { DateChip } from './DateChip'

interface TaskDeckProps {
  /** Tasks in this deck/slot, earliest on top. */
  tasks: StudyTask[]
  /** Complete/toggle the top task. */
  onToggle?: (id: string) => void
  /** Open editor for a task. */
  onEdit?: (task: StudyTask) => void
  /** Delete the top task. */
  onDelete?: (id: string) => void
  timeFormat24?: boolean
  /** Local today key (YYYY-MM-DD) for overdue/today styling. */
  todayKey?: string
  /** Show the deck as completed (muted). */
  completed?: boolean
}

const CARD_HEIGHT = 74
const CARD_OFFSET = 10

function deckDayLabel(key: string): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(new Date(`${key}T00:00:00`))
}

/** A stacked deck of task cards occupying one list slot. Earliest is on top. */
export function TaskDeck({ tasks, onToggle, onEdit, onDelete, timeFormat24 = false, todayKey, completed = false }: TaskDeckProps) {
  const visible = tasks.slice(0, 3)
  const height = CARD_HEIGHT + (visible.length - 1) * CARD_OFFSET

  return (
    <div className="relative w-full" style={{ height: `${height}px` }}>
      {visible.map((task, index) => {
        const displayDate = taskDisplayDate(task)
        const isTop = index === 0
        const isToday = !task.done && !completed && todayKey === displayDate
        const isOverdue = !task.done && !completed && !!todayKey && displayDate < todayKey
        const surfaceClass = task.done || completed
          ? 'border-line bg-surface-2'
          : isOverdue
            ? 'border-rose-500 bg-rose-50 ring-1 ring-rose-500/40 dark:bg-rose-950'
            : isToday
              ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500/50 dark:bg-brand-950'
              : 'border-line bg-surface'

        // Only the top card carries content. Cards behind it are opaque edge
        // strips, so their labels never bleed through the card in front.
        if (!isTop) {
          return (
            <div
              key={`${task.id}-${index}`}
              aria-hidden="true"
              className={cn('absolute left-0 right-0 overflow-hidden rounded-xl border shadow-sm', surfaceClass)}
              style={{ top: `${index * CARD_OFFSET}px`, height: `${CARD_HEIGHT}px`, zIndex: visible.length - index }}
            />
          )
        }

        return (
          <div
            key={`${task.id}-${index}`}
            className={cn('absolute left-0 right-0 overflow-hidden rounded-xl border', surfaceClass)}
            style={{ top: `${index * CARD_OFFSET}px`, height: `${CARD_HEIGHT}px`, zIndex: visible.length - index }}
          >
            <div className="flex h-full items-center gap-3 p-2.5">
              {onToggle ? (
                <button
                  type="button"
                  onClick={() => onToggle(task.id)}
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-lg border-2 transition shadow-sm',
                    task.done
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-brand-500 bg-brand-50/70 text-transparent hover:border-brand-600 hover:bg-brand-100 dark:bg-brand-500/10',
                  )}
                  aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
                  title={task.done ? 'Mark as not done' : 'Mark as done'}
                >
                  <Check size={15} strokeWidth={3} className={cn(task.done ? 'opacity-100' : 'opacity-0')} />
                </button>
              ) : (
                <span className={cn('grid size-6 shrink-0 place-items-center rounded-lg border-2', (task.done || completed) ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-line bg-surface-2')}>
                  {(task.done || completed) && <Check size={15} strokeWidth={3} />}
                </span>
              )}
              <div className="min-w-0 flex-1">
                {onEdit ? (
                  <button type="button" onClick={() => onEdit(task)} className="block w-full text-left" title="View or edit details">
                    <p className={cn('truncate text-sm font-semibold', (task.done || completed) && 'line-through')}>{task.title}</p>
                  </button>
                ) : (
                  <p className={cn('truncate text-sm font-semibold', (task.done || completed) && 'line-through')}>{task.title}</p>
                )}
                <div className="mt-0.5 flex items-center gap-2 overflow-hidden text-[0.7rem] text-muted">
                  {isOverdue ? (
                    <span className="flex shrink-0 items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                      <Clock3 size={11} /> Overdue
                    </span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1 font-medium text-brand-600 dark:text-brand-400">
                      <Clock3 size={11} /> {formatTime(task.time, timeFormat24)}
                    </span>
                  )}
                  {task.repeat && task.repeat !== 'none' && <span className="shrink-0 rounded border border-line bg-surface-2 px-1 text-[0.65rem] font-semibold">{task.repeat}</span>}
                  {tasks.length > 1 && <span className="shrink-0 rounded bg-brand-100 px-1 text-[0.65rem] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">{tasks.length} in deck</span>}
                  {task.notes && <span className="truncate">{task.notes}</span>}
                </div>
              </div>
              <DateChip date={displayDate} label={deckDayLabel(displayDate)} tone="task" isToday={isToday} />
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(task.id)}
                  className="btn btn-ghost size-7 !px-0"
                  title="Delete task"
                  aria-label="Delete task"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
