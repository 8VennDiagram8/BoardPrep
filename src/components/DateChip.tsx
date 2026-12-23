import { cn } from '../lib/utils'

/** Compact date tile; filled and high-contrast when the item is scheduled today. */
export function DateChip({
  date,
  label,
  tone,
  isToday,
}: {
  date: string
  label: string
  tone: 'task' | 'event'
  isToday: boolean
}) {
  return (
    <span
      title={date}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-lg text-[0.65rem] font-bold transition',
        isToday
          ? tone === 'task'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'bg-purple-600 text-white shadow-sm'
          : tone === 'task'
            ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
            : 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
      )}
    >
      {label}
    </span>
  )
}
