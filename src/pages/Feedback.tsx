import {
  AlertCircle,
  Bug,
  Check,
  Lightbulb,
  MessageSquare,
  Send,
  Star,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Badge, EmptyState, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import type { FeedbackStatus, FeedbackType, ProgramId } from '../lib/types'
import { cn } from '../lib/utils'

const TYPES: Array<{ id: FeedbackType; label: string; icon: typeof MessageSquare; hint: string }> = [
  { id: 'feedback', label: 'Feedback', icon: MessageSquare, hint: 'General comments about Studdi' },
  { id: 'bug', label: 'Bug report', icon: Bug, hint: 'Something is broken or wrong' },
  { id: 'review', label: 'Review', icon: Star, hint: 'Rate your experience' },
  { id: 'suggestion', label: 'Suggestion', icon: Lightbulb, hint: 'An idea to make it better' },
]

const STATUS_TONES: Record<FeedbackStatus, 'warning' | 'brand' | 'success'> = {
  open: 'warning',
  'in-progress': 'brand',
  resolved: 'success',
}

export function Feedback() {
  const { feedback, sendFeedback, setFeedbackStatus, availablePrograms, feedbackAdmin, catalog } = useApp()
  const [tab, setTab] = useState<'send' | 'inbox'>('send')
  const [tabKey, setTabKey] = useState(0)
  const [type, setType] = useState<FeedbackType>('feedback')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState(5)
  const [programId, setProgramId] = useState<ProgramId | ''>('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSuccess(false)
    if (!subject.trim() || !message.trim()) {
      setError('Add a subject and a message.')
      return
    }
    setBusy(true)
    await sendFeedback({
      type,
      subject: subject.trim(),
      message: message.trim(),
      rating: type === 'review' ? rating : null,
      programId: programId || null,
    })
    setBusy(false)
    setSuccess(true)
    setSubject('')
    setMessage('')
  }

  const visible = feedback.filter((item) => statusFilter === 'all' || item.status === statusFilter)

  return (
    <div>
      <PageHeader
        eyebrow="Help shape Studdi"
        title="Feedback & support"
        description="Tell us what's working, what's broken, or what you'd like to see next. Every message goes to the admin inbox."
      />

      <div className="mb-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setTab('send')
            setTabKey((value) => value + 1)
          }}
          className={cn('btn !text-xs', tab === 'send' ? 'btn-primary' : 'btn-secondary')}
        >
          <Send size={15} /> Send feedback
        </button>
        {feedbackAdmin && (
          <button
            type="button"
            onClick={() => {
              setTab('inbox')
              setTabKey((value) => value + 1)
            }}
            className={cn('btn !text-xs', tab === 'inbox' ? 'btn-primary' : 'btn-secondary')}
          >
            <MessageSquare size={15} /> Admin inbox ({feedback.length})
          </button>
        )}
      </div>

      {tab === 'send' ? (
        <div key={`send-${tabKey}`} className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <section className="card h-fit p-5">
            <h2 className="heading mb-4 text-base">What is this about?</h2>
            <div className="space-y-2">
              {TYPES.map(({ id, label, icon: Icon, hint }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setType(id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition',
                    type === id
                      ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
                      : 'border-line bg-surface-2 hover:border-brand-300',
                  )}
                >
                  <span className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-lg',
                    type === id ? 'bg-brand-600 text-white' : 'bg-bg-soft text-muted',
                  )}>
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink">{label}</span>
                    <span className="block text-[0.7rem] text-muted">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
            {type === 'review' && (
              <div className="mt-5">
                <span className="mb-2 block text-xs font-semibold text-muted">Your rating</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRating(value)}
                      aria-label={`${value} stars`}
                      className="p-1"
                    >
                      <Star
                        size={24}
                        className={cn(
                          value <= rating ? 'fill-amber-400 text-amber-400' : 'text-line',
                        )}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="card p-5 sm:p-6">
            <form onSubmit={submit} className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Subject</span>
                <input
                  className="input"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder="Short summary"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Message</span>
                <textarea
                  className="input min-h-40 resize-y"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder={
                    type === 'bug'
                      ? 'What happened? What did you expect? Steps to reproduce…'
                      : 'Tell us in detail…'
                  }
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Related program (optional)</span>
                <select
                  className="input"
                  value={programId}
                  onChange={(event) => setProgramId(event.target.value as ProgramId | '')}
                >
                  <option value="">Not program-specific</option>
                  {availablePrograms.map((program) => (
                    <option key={program.id} value={program.id}>{program.code}</option>
                  ))}
                </select>
              </label>
              {error && (
                <p className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                  <AlertCircle size={14} /> {error}
                </p>
              )}
              {success && (
                <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Check size={14} /> Sent. Thank you — we read every message.
                </p>
              )}
              <button type="submit" className="btn btn-primary w-full" disabled={busy}>
                {busy ? <Send size={16} /> : <Send size={16} />}
                {busy ? 'Sending…' : 'Send message'}
              </button>
            </form>
          </section>
        </div>
      ) : (
        <section key={`inbox-${tabKey}`} className="card p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="heading text-base">All messages</h2>
            <select
              className="input max-w-full !w-auto !py-1.5 !text-xs"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'all' | FeedbackStatus)}
            >
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="in-progress">In progress</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
          {visible.length === 0 ? (
            <EmptyState icon="📭" title="No messages" description="Submitted feedback will appear here." />
          ) : (
            <div className="space-y-3">
              {visible.map((item) => (
                <div key={item.id} className="rounded-xl border border-line p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{item.type}</Badge>
                    <Badge tone={STATUS_TONES[item.status]}>{item.status}</Badge>
                    {item.programId && (
                      <Badge tone="brand">
                        {catalog.programs.find((p) => p.id === item.programId)?.code}
                      </Badge>
                    )}
                    {item.rating !== null && (
                      <span className="flex items-center gap-1 text-xs text-amber-500">
                        <Star size={13} className="fill-amber-400" /> {item.rating}/5
                      </span>
                    )}
                    <span className="ml-auto text-[0.7rem] text-muted">
                      {new Intl.DateTimeFormat('en-PH', {
                        month: 'short', day: 'numeric', year: 'numeric',
                      }).format(new Date(item.createdAt))}
                    </span>
                  </div>
                  <p className="text-sm font-semibold">{item.subject}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted">{item.message}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[0.7rem] text-muted">
                    <span>{item.userName}</span>
                    <span>{item.userEmail}</span>
                    {feedbackAdmin && (
                      <select
                        className="input ml-auto max-w-full !w-auto !py-1 !text-xs"
                        value={item.status}
                        onChange={(event) => void setFeedbackStatus(item.id, event.target.value as FeedbackStatus)}
                      >
                        <option value="open">Open</option>
                        <option value="in-progress">In progress</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
