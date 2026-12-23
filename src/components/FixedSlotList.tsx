import type { ReactNode } from 'react'
import { cn } from '../lib/utils'

interface FixedSlotListProps<T> {
  items: T[]
  getKey: (item: T) => string
  renderItem: (item: T) => ReactNode
  placeholder: string
  onPlaceholderClick?: () => void
  rowHeight?: number
  gap?: number
  slots?: number
  className?: string
}

/** Fixed-height list sized for `slots` rows, scrollable once there are more. */
export function FixedSlotList<T>({
  items,
  getKey,
  renderItem,
  placeholder,
  onPlaceholderClick,
  rowHeight = 76,
  gap = 8,
  slots = 5,
  className,
}: FixedSlotListProps<T>) {
  const height = slots * rowHeight + (slots - 1) * gap
  const blankCount = Math.max(0, slots - items.length)

  return (
    <div className={cn('scrollbar-thin overflow-y-auto pr-1', className)} style={{ height }}>
      <div className="flex flex-col" style={{ gap }}>
        {items.map((item) => (
          <div key={getKey(item)} className="shrink-0 overflow-hidden" style={{ height: rowHeight }}>
            {renderItem(item)}
          </div>
        ))}
        {Array.from({ length: blankCount }, (_, index) =>
          onPlaceholderClick ? (
            <button
              key={`blank-${index}`}
              type="button"
              onClick={onPlaceholderClick}
              className="flex shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-[0.7rem] text-muted/80 transition hover:border-brand-400 hover:text-ink"
              style={{ height: rowHeight }}
            >
              {placeholder}
            </button>
          ) : (
            <div
              key={`blank-${index}`}
              className="flex shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-[0.7rem] text-muted/80"
              style={{ height: rowHeight }}
            >
              {placeholder}
            </div>
          ),
        )}
      </div>
    </div>
  )
}
