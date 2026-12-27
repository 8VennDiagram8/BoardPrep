import { Check } from 'lucide-react'
import type { StudyTask } from '../lib/types'
import { cn, formatTime, taskDisplayDate } from '../lib/utils'
import { DateChip } from './DateChip'

interface TaskDeckProps {
  /**
   * Repeating tasks that make up the deck. They must be sorted by display
   * date ascending, so the earliest task is the topmost card of the deck.
   */
  tasks: StudyTask[]
  /** Called with a task id when a deck card's check is used to complete it. */
  onToggle?: (id: string) => void
  /** Time format setting (24-hour preference). */
  timeFormat24?: boolean
}

/** Vertical offset applied between deck cards, so cards stack like a deck. */
const CARD_OFFSET = 12

function deckDayLabel(key: string): string {
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' }).format(new Date(`${key}T00:00:00`))
}

/** Stack of repeating task cards. All cards sit on the same list position; the earliest is on top. */
export function TaskDeck({ tasks, onToggle, timeFormat24 = false }: TaskDeckProps) {
  return (
    <div className="relative h-full w-full">
      {tasks.map((task, index) => {
        const displayDate = taskDisplayDate(task)
        return (
          <div
            key={task.id}
            className={cn(
              'absolute left-0 right-0 rounded-xl border p-2.5',
              task.done
                ? 'border-line bg-surface-2 opacity-60'
                : 'border-line bg-surface',
            )}
            style={{ top: `${index * CARD_OFFSET}px`, zIndex: tasks.length - index }}
          >
            <div className="flex items-center gap-3">
              {onToggle && (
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
                >
                  <Check size={15} strokeWidth={3} className={cn(task.done && 'opacity-100')} />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p className={cn('truncate text-sm font-semibold', task.done && 'line-through')}>{task.title}</p>
                <div className="mt-0.5 flex items-center gap-2 overflow-hidden text-[0.7rem] text-muted">
                  <span className="flex shrink-0 items-center gap-1 font-medium text-brand-600 dark:text-brand-400">
                    {formatTime(task.time, timeFormat24)}
                  </span>
                  {task.repeat && <span className="shrink-0 rounded border border-line bg-surface-2 px-1 text-[0.65rem] font-semibold">{task.repeat}</span>}
                  {task.notes && <span className="truncate">{task.notes}</span>}
                </div>
              </div>
              <DateChip date={displayDate} label={deckDayLabel(displayDate)} tone="task" />
            </div>
          </div>
        )
      })}
    </div>
  )
}
