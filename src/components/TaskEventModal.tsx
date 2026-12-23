import { CalendarPlus, ListTodo, Plus, Save, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { ProgramId } from '../lib/types'

export interface TaskEventFormValues {
  title: string
  date: string
  time: string
  notes: string
  programId: ProgramId | null
}

export interface TaskEventInitialValues {
  title: string
  date: string
  time: string
  notes: string
  programId: ProgramId | ''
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
  const isTask = mode === 'task'

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !date) return
    onSubmit({
      title: title.trim(),
      date,
      time,
      notes: notes.trim(),
      programId: programId || null,
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="animate-pop-in w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="heading flex items-center gap-2 text-lg">
            {isTask ? <ListTodo size={19} className="text-brand-500" /> : <CalendarPlus size={19} className="text-purple-500" />}
            {isEditing
              ? isTask ? 'Task details' : 'Event / activity details'
              : isTask ? 'Add a task' : 'Add event / activity'}
          </h3>
          <button type="button" className="btn btn-ghost size-8 !px-0" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">
              {isTask ? 'Task' : 'Event or activity'}
            </span>
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={isTask ? "e.g. Review Ohm's Law problems" : 'e.g. Group review session'}
              autoFocus
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Date</span>
              <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Time (optional)</span>
              <input
                className="input"
                type="time"
                lang="en-PH"
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
          </div>
          {isTask && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted">Program (optional)</span>
              <select className="input" value={programId} onChange={(event) => setProgramId(event.target.value as ProgramId | '')}>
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
              onChange={(event) => setNotes(event.target.value)}
              placeholder={isTask ? 'Topics, pages, reminders…' : 'Location, topics, reminders…'}
            />
          </label>
          <div className="flex gap-2 pt-2">
            {onDelete && (
              <button
                type="button"
                className="btn btn-secondary !text-rose-600 dark:!text-rose-400"
                onClick={() => { onDelete(); onClose() }}
              >
                <Trash2 size={15} /> Delete
              </button>
            )}
            <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary flex-1">
              {isEditing ? <Save size={15} /> : <Plus size={15} />}
              {isEditing ? 'Save' : `Add ${isTask ? 'task' : 'event'}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
