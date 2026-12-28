import { cn } from '../lib/utils'

/** Compact date tile shown at the right end of a task or event row. */
export function DateChip({
  date,
  label,
  tone,
  isToday = false,
}: {
  date: string
  label: string
  tone: 'task' | 'event'
  isToday?: boolean
}) {
  return (
    <span
      title={date}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-lg text-[0.65rem] font-bold transition',
        tone === 'task'
          ? 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300'
          : 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
      )}
    >
      {isToday ? 'Today' : label}
    </span>
  )
}
