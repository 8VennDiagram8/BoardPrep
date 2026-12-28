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
  /** Optional CSS max-height (e.g. '42dvh') so the list fits short phone screens. */
  maxHeight?: string
  /** Override the responsive CSS row scale (e.g. 1 to keep full-size rows on mobile). */
  slotScale?: number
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
  maxHeight,
  slotScale,
}: FixedSlotListProps<T>) {
  const blankCount = Math.max(0, slots - items.length)

  return (
    <div
      className={cn(
        'fixed-slot-list scrollbar-thin h-[calc(var(--slot-count)*var(--slot-row-h)*var(--slot-scale,1)+(var(--slot-count)-1)*var(--slot-gap)*var(--slot-scale,1))] overflow-y-auto overscroll-contain pr-1',
        className,
      )}
      style={
        {
          '--slot-count': slots,
          '--slot-row-h': `${rowHeight}px`,
          '--slot-gap': `${gap}px`,
          ...(slotScale !== undefined ? { '--slot-scale': slotScale } : {}),
          ...(maxHeight ? { maxHeight } : {}),
        } as React.CSSProperties
      }
    >
      <div className="flex flex-col" style={{ gap }}>
        {items.map((item) => (
          <div key={getKey(item)} className="h-[calc(var(--slot-row-h)*var(--slot-scale,1))] shrink-0 overflow-hidden">
            {renderItem(item)}
          </div>
        ))}
        {Array.from({ length: blankCount }, (_, index) =>
          onPlaceholderClick ? (
            <button
              key={`blank-${index}`}
              type="button"
              onClick={onPlaceholderClick}
              className="flex h-[calc(var(--slot-row-h)*var(--slot-scale,1))] shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-[0.7rem] text-muted/80 transition hover:border-brand-400 hover:text-ink"
            >
              {placeholder}
            </button>
          ) : (
            <div
              key={`blank-${index}`}
              className="flex h-[calc(var(--slot-row-h)*var(--slot-scale,1))] shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-[0.7rem] text-muted/80"
            >
              {placeholder}
            </div>
          ),
        )}
      </div>
    </div>
  )
}
