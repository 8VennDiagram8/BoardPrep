import { Clock3 } from 'lucide-react'
import { cn } from '../lib/utils'

export interface AccuracyDay {
  day: number
  value: number | null
  sessions: unknown[]
}

export interface TimeDay {
  day: number
  practiceHours: number
  timerHours: number
  overallHours: number
}

/** Stepped area outline (step-after), closing down to the baseline (0–10h scale). */
function steppedPath(values: number[], close: boolean): string {
  if (values.length === 0) return ''
  const width = 100 / values.length
  const y = (value: number) => 100 - Math.min(1, value / 10) * 100
  let path = `M0,${y(values[0]).toFixed(2)}`
  values.forEach((value, index) => {
    const nextX = ((index + 1) * width).toFixed(2)
    path += ` H${nextX} V${y(values[index + 1] ?? value).toFixed(2)}`
  })
  return close ? `${path} V100 H0 Z` : path
}

export function TrendChart({
  tab,
  dailyAccuracy,
  dailyTime,
  monthAverage,
  monthTimerHours,
  zoom = 1,
  labelSize = 'text-[0.5rem]',
}: {
  tab: 'accuracy' | 'time'
  dailyAccuracy: AccuracyDay[]
  dailyTime: TimeDay[]
  monthAverage: number
  monthTimerHours: number
  zoom?: number
  labelSize?: string
}) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <div style={{ minWidth: `${zoom * 100}%` }}>
        {tab === 'accuracy' ? (
          <>
            <div className="flex gap-2">
              <div className="flex w-10 shrink-0 flex-col justify-between pb-5 text-right text-[0.6rem] tabular-nums text-muted" aria-hidden="true">
                <span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="relative h-44 sm:h-52">
                  {[0, 25, 50, 75, 100].map((tick) => (
                    <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${tick}%` }} />
                  ))}
                  <div className="relative flex h-full items-end gap-px">
                    {dailyAccuracy.map(({ day, value, sessions }) => (
                      <div
                        key={day}
                        className="group relative flex h-full flex-1 items-end justify-center"
                        title={value === null
                          ? `Day ${day}: no sessions`
                          : `Day ${day}: ${value}% (${sessions.length} session${sessions.length === 1 ? '' : 's'})`}
                      >
                        {value !== null && (
                          <span className="pointer-events-none absolute -top-4 hidden rounded bg-surface px-1 text-[0.6rem] font-bold shadow group-hover:block">
                            {value}%
                          </span>
                        )}
                        <div
                          className={cn(
                            'w-full rounded-t-sm transition group-hover:opacity-100',
                            value === null
                              ? 'bg-line/60'
                              : value >= 75 ? 'bg-emerald-500 opacity-85' : value >= 50 ? 'bg-amber-500 opacity-85' : 'bg-rose-500 opacity-85',
                          )}
                          style={{ height: `${value === null ? 2 : Math.max(4, value)}%` }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-1 flex gap-px">
                  {dailyAccuracy.map(({ day }) => (
                    <span key={day} className={cn('flex-1 text-center tabular-nums text-muted', labelSize)}>{day}</span>
                  ))}
                </div>
                <p className="mt-2 text-right text-[0.6rem] text-muted">Day of month · Avg {monthAverage}%</p>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3 text-[0.65rem] text-muted">
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-sky-500/75" /> Overall study</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald-500/75" /> Practice time</span>
              <span className="ml-auto flex items-center gap-1"><Clock3 size={12} /> {monthTimerHours.toFixed(1)}h timer sessions</span>
            </div>
            <div className="flex gap-2">
              <div className="flex w-10 shrink-0 flex-col justify-between pb-5 text-right text-[0.6rem] tabular-nums text-muted" aria-hidden="true">
                <span>10h</span><span>8h</span><span>6h</span><span>4h</span><span>2h</span><span>0h</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="relative h-44 overflow-hidden sm:h-52">
                  {[0, 2, 4, 6, 8, 10].map((tick) => (
                    <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(tick / 10) * 100}%` }} />
                  ))}
                  <svg
                    className="absolute inset-0 size-full"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-label="Stepped area chart of study hours per day"
                  >
                    <path d={steppedPath(dailyTime.map((item) => item.overallHours), true)} fill="#0ea5e9" fillOpacity="0.28" stroke="none" />
                    <path
                      d={steppedPath(dailyTime.map((item) => item.overallHours), false)}
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth="1.6"
                      vectorEffect="non-scaling-stroke"
                    />
                    <path d={steppedPath(dailyTime.map((item) => item.practiceHours), true)} fill="#10b981" fillOpacity="0.22" stroke="none" />
                    <path
                      d={steppedPath(dailyTime.map((item) => item.practiceHours), false)}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <div className="absolute inset-0 flex">
                    {dailyTime.map(({ day, overallHours, practiceHours }) => (
                      <div
                        key={day}
                        className="h-full flex-1"
                        title={`Day ${day} · Overall ${overallHours.toFixed(2)}h · Practice ${practiceHours.toFixed(2)}h`}
                      />
                    ))}
                  </div>
                </div>
                <div className="mt-1 flex gap-px">
                  {dailyTime.map(({ day }) => (
                    <span key={day} className={cn('flex-1 text-center tabular-nums text-muted', labelSize)}>{day}</span>
                  ))}
                </div>
                <p className="mt-2 text-right text-[0.6rem] text-muted">Day of month</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
