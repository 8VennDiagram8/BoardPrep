import { CalendarPlus, ListTodo, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { effectiveTaskDate } from '../lib/utils'
import type { ProgramId, TaskRepeat, TaskRepeatDay } from '../lib/types'

export interface TaskEventFormValues {
  title: string
  date: string
  time: string
  notes: string
  programId: ProgramId | null
  repeat: TaskRepeat
  endDate?: string
  repeatDays?: TaskRepeatDay[]
}

export interface TaskEventInitialValues {
  title: string
  date: string
  time: string
  notes: string
  programId: ProgramId | ''
  repeat: TaskRepeat
  endDate?: string
  repeatDays?: TaskRepeatDay[]
}

export function TaskEventModal({
  mode,
  initial,
  isEditing = false,
  programs,
  onClose,
  onSubmit,
  onDelete,
}: {
  mode: 'task' | 'event'
  initial: TaskEventInitialValues
  isEditing?: boolean
  programs: Array<{ id: ProgramId; code: string }>
  onClose: () => void
  onSubmit: (values: TaskEventFormValues) => void
  onDelete?: () => void
}) {
  const [title, setTitle] = useState(initial.title)
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [notes, setNotes] = useState(initial.notes)
  const [programId, setProgramId] = useState<ProgramId | ''>(initial.programId)
  const [repeat, setRepeat] = useState<TaskRepeat>(initial.repeat ?? 'none')
  const [endDate, setEndDate] = useState(initial.endDate ?? '')
  const [repeatDays, setRepeatDays] = useState<TaskRepeatDay[]>(initial.repeatDays ?? [])
  const [readOnly, setReadOnly] = useState(isEditing)
  const formRef = useRef<HTMLFormElement>(null)
  const isTask = mode === 'task'
  const DAY_OPTIONS: TaskRepeatDay[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  function toggleRepeatDay(day: TaskRepeatDay) {
    setRepeatDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (readOnly || !title.trim() || !date) return
    if (isTask && repeat === 'weekly' && repeatDays.length === 0) return
    // For weekly repetition the start date is only a starting point: the
    // stored/displayed date becomes the earliest of the selected weekdays
    // within the 7 days starting from it.
    const submittedDate = isTask && repeat === 'weekly'
      ? effectiveTaskDate({ repeat, repeatDays, date })
      : date
    onSubmit({
      title: title.trim(),
      date: submittedDate,
      time,
      notes: notes.trim(),
      programId: programId || null,
      repeat,
      endDate: isTask && repeat !== 'none' && endDate ? endDate : undefined,
      repeatDays: isTask && repeat === 'weekly' ? repeatDays : undefined,
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <div
        className="animate-pop-in w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="heading flex items-center gap-2 text-lg">
            {isTask ? <ListTodo size={19} className="text-brand-500" /> : <CalendarPlus size={19} className="text-purple-500" />}
            {readOnly
              ? isTask ? 'Task details' : 'Event / activity details'
              : isEditing ? 'Edit details' : isTask ? 'Add a task' : 'Add event / activity'}
          </h3>
          <button type="button" className="btn btn-ghost size-8 !px-0" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </div>

        <form ref={formRef} onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">
              {isTask ? 'Task' : 'Event or activity'}
            </span>
            <input
              className="input"
              value={title}
              disabled={readOnly}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={isTask ? "e.g. Review Ohm's Law problems" : 'e.g. Group review session'}
              autoFocus={!readOnly}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">{isTask ? 'Start date' : 'Date'}</span>
              <input
                className="input"
                type="date"
                value={date}
                disabled={readOnly}
                onChange={(event) => setDate(event.target.value)}
                required
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Time (optional)</span>
              <input
                className="input"
                type="time"
                lang="en-PH"
                value={time}
                disabled={readOnly}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
          </div>
          {isTask && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Repeat</span>
              <select
                className="input"
                value={repeat}
                disabled={readOnly}
                onChange={(event) => setRepeat(event.target.value as TaskRepeat)}
              >
                <option value="none">None</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
          )}
          {isTask && repeat !== 'none' && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">End date (optional)</span>
              <input
                className="input"
                type="date"
                value={endDate}
                disabled={readOnly}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
          )}
          {isTask && repeat === 'weekly' && (
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted">Repeat on</span>
              <div className="flex flex-wrap gap-2">
                {DAY_OPTIONS.map((day) => (
                  <label
                    key={day}
                    className="flex cursor-pointer items-center gap-1 rounded border border-line bg-surface-2 px-2 py-1 text-xs font-medium"
                  >
                    <input
                      type="checkbox"
                      checked={repeatDays.includes(day)}
                      onChange={() => toggleRepeatDay(day)}
                    />
                    {day}
                  </label>
                ))}
              </div>
            </div>
          )}
          {isTask && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Program (optional)</span>
              <select
                className="input"
                value={programId}
                disabled={readOnly}
                onChange={(event) => setProgramId(event.target.value as ProgramId | '')}
              >
                <option value="">Any program</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>{program.code}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">
              {isTask ? 'Notes (optional)' : 'Description (optional)'}
            </span>
            <textarea
              className="input min-h-16 resize-y"
              value={notes}
              disabled={readOnly}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={isTask ? 'Topics, pages, reminders…' : 'Location, topics, reminders…'}
            />
          </label>
          <div className="flex gap-2 pt-2">
            {!readOnly && onDelete && (
              <button
                type="button"
                className="btn btn-secondary !text-rose-600 dark:!text-rose-400"
                onClick={() => { onDelete(); onClose() }}
              >
                <Trash2 size={15} /> Delete
              </button>
            )}
            <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </button>
            {readOnly ? (
              isEditing ? (
                <button
                  key="edit-mode"
                  type="button"
                  className="btn btn-primary flex-1"
                  onClick={() => setReadOnly(false)}
                >
                  <Pencil size={15} /> Edit
                </button>
              ) : null
            ) : (
              <button
                key="save-mode"
                type="button"
                className="btn btn-primary flex-1"
                onClick={() => formRef.current?.requestSubmit()}
              >
                {isEditing ? <Save size={15} /> : <Plus size={15} />}
                {isEditing ? 'Save' : `Add ${isTask ? 'task' : 'event'}`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
