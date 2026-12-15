import {
  AlertCircle,
  Check,
  FileImage,
  LoaderCircle,
  Plus,
  Search,
  Sigma,
  Sparkles,
  Trash2,
  Type,
  WandSparkles,
} from 'lucide-react'
import { useMemo, useState, type ChangeEvent } from 'react'
import { Badge, EmptyState } from '../components/ui'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { requestGeneratedNote } from '../lib/gemini'
import { createId } from '../lib/local'
import type { NoteBlock, NoteBlockType, ProgramId, StudyNote } from '../lib/types'
import { cn } from '../lib/utils'

/* -------------------------------------------------------------------------- */
/* Questionnaires (admin only)                                                */
/* -------------------------------------------------------------------------- */

export function QuestionnairesPanel() {
  const { catalog, isAdmin } = useApp()
  const [programFilter, setProgramFilter] = useState('all')
  const [subjectFilter, setSubjectFilter] = useState('all')
  const [topicFilter, setTopicFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(40)

  const filtered = useMemo(() => {
    return catalog.questions.filter((question) => {
      if (programFilter !== 'all' && question.programId !== programFilter) return false
      if (subjectFilter !== 'all' && question.subjectId !== subjectFilter) return false
      if (topicFilter !== 'all' && question.topicId !== topicFilter) return false
      if (search.trim()) {
        const needle = search.trim().toLowerCase()
        return question.prompt.toLowerCase().includes(needle) ||
          question.explanation.toLowerCase().includes(needle)
      }
      return true
    })
  }, [catalog.questions, programFilter, subjectFilter, topicFilter, search])

  if (!isAdmin) {
    return (
      <EmptyState
        icon="🔒"
        title="Admin only"
        description="The full question bank with answers and solutions is available to the admin account."
      />
    )
  }

  const subjects = catalog.subjects.filter((item) =>
    programFilter === 'all' || item.programId === programFilter,
  )
  const topics = catalog.topics.filter((item) =>
    (subjectFilter === 'all' || item.subjectId === subjectFilter) &&
    (programFilter === 'all' || item.programId === programFilter),
  )

  return (
    <div>
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-4">
        <div className="flex min-w-52 flex-1 items-center gap-2 rounded-lg border border-line bg-surface-2 px-3">
          <Search size={15} className="text-muted" />
          <input
            className="w-full bg-transparent py-2 text-sm outline-none"
            placeholder="Search questions or solutions…"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setLimit(40) }}
          />
        </div>
        <select className="input !w-auto" value={programFilter} onChange={(event) => { setProgramFilter(event.target.value); setSubjectFilter('all'); setTopicFilter('all'); setLimit(40) }}>
          <option value="all">All programs</option>
          {catalog.programs.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
        </select>
        <select className="input !w-auto" value={subjectFilter} onChange={(event) => { setSubjectFilter(event.target.value); setTopicFilter('all'); setLimit(40) }}>
          <option value="all">All subjects</option>
          {subjects.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
        </select>
        <select className="input !w-auto" value={topicFilter} onChange={(event) => { setTopicFilter(event.target.value); setLimit(40) }}>
          <option value="all">All topics</option>
          {topics.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <Badge tone="brand">{filtered.length} questions</Badge>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="🔍" title="No matching questions" description="Adjust the filters or search term." />
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, limit).map((question, index) => (
            <div key={question.id} className="card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="chip">#{index + 1}</span>
                <Badge tone="neutral">{catalog.programs.find((p) => p.id === question.programId)?.code}</Badge>
                <Badge tone="neutral">{catalog.subjects.find((s) => s.id === question.subjectId)?.code}</Badge>
                <Badge tone="neutral">{catalog.topics.find((t) => t.id === question.topicId)?.name}</Badge>
                <Badge tone={question.source === 'seed' ? 'brand' : 'success'}>
                  {question.source ?? 'seed'}
                </Badge>
              </div>
              <p className="text-sm font-semibold leading-relaxed">{question.prompt}</p>
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {question.options.map((option, optionIndex) => (
                  <div
                    key={optionIndex}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs',
                      optionIndex === question.answerIndex
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
                        : 'border-line bg-surface-2 text-muted',
                    )}
                  >
                    <strong>{String.fromCharCode(65 + optionIndex)}.</strong> {option}
                    {optionIndex === question.answerIndex && <Check size={13} className="ml-1 inline" />}
                  </div>
                ))}
              </div>
              <p className="mt-3 rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-muted">
                <strong className="text-ink">Solution: </strong>{question.explanation}
              </p>
            </div>
          ))}
          {filtered.length > limit && (
            <button type="button" className="btn btn-secondary w-full" onClick={() => setLimit((value) => value + 40)}>
              Show more ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Notes                                                                      */
/* -------------------------------------------------------------------------- */

const BLOCK_ICONS: Record<NoteBlockType, typeof Type> = {
  text: Type,
  equation: Sigma,
  image: FileImage,
}

function newBlock(type: NoteBlockType): NoteBlock {
  return { id: `block-${createId()}`, type, content: '', caption: '' }
}

export function NotesPanel() {
  const { catalog, notes, storeNote, removeNote, availablePrograms } = useApp()
  const { user } = useAuth()
  const [programId, setProgramId] = useState<ProgramId>(() => availablePrograms[0]?.id ?? 'ecele')
  const [subjectId, setSubjectId] = useState(() => catalog.subjects.find((item) => item.programId === (availablePrograms[0]?.id ?? 'ecele'))?.id ?? '')
  const [topicId, setTopicId] = useState('')
  const [draft, setDraft] = useState<StudyNote | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const subjects = catalog.subjects.filter((item) => item.programId === programId)
  const topics = catalog.topics.filter((item) => item.subjectId === subjectId)
  const categoryNotes = notes.filter((item) =>
    item.programId === programId && item.subjectId === subjectId &&
    (!topicId || item.topicId === topicId),
  )
  const bankQuestions = catalog.questions.filter((question) =>
    question.programId === programId && question.subjectId === subjectId &&
    (!topicId || question.topicId === topicId),
  )

  function handleProgram(next: ProgramId) {
    setProgramId(next)
    const first = catalog.subjects.find((item) => item.programId === next)?.id ?? ''
    setSubjectId(first)
    setTopicId('')
  }

  function handleSubject(next: string) {
    setSubjectId(next)
    setTopicId('')
  }

  async function generate() {
    setError(null)
    if (bankQuestions.length === 0) {
      setError('There are no questions in this topic to build notes from.')
      return
    }
    setBusy(true)
    try {
      const generated = await requestGeneratedNote({
        programName: catalog.programs.find((item) => item.id === programId)?.name ?? programId,
        subjectName: catalog.subjects.find((item) => item.id === subjectId)?.name ?? subjectId,
        topicName: catalog.topics.find((item) => item.id === topicId)?.name ?? 'Topic',
        questions: bankQuestions.map((question) => ({
          prompt: question.prompt,
          explanation: question.explanation,
        })),
      })
      setDraft({
        id: `note-${createId()}`,
        userId: user?.id ?? 'anonymous',
        programId,
        subjectId,
        topicId: topicId || topics[0]?.id || '',
        title: generated.title,
        blocks: generated.blocks.map((block) => ({ ...block, id: `block-${createId()}` })),
        verified: false,
        source: 'generated',
        createdAt: new Date().toISOString(),
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate notes.')
    } finally {
      setBusy(false)
    }
  }

  function startBlank() {
    setError(null)
    setDraft({
      id: `note-${createId()}`,
      userId: user?.id ?? 'anonymous',
      programId,
      subjectId,
      topicId: topicId || topics[0]?.id || '',
      title: '',
      blocks: [newBlock('text')],
      verified: true,
      source: 'manual',
      createdAt: new Date().toISOString(),
    })
  }

  function updateDraft(patch: Partial<StudyNote>) {
    setDraft((current) => (current ? { ...current, ...patch } : current))
  }

  function updateBlock(id: string, patch: Partial<NoteBlock>) {
    setDraft((current) => current
      ? { ...current, blocks: current.blocks.map((block) => block.id === id ? { ...block, ...patch } : block) }
      : current)
  }

  async function onImageUpload(blockId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 1.5 * 1024 * 1024) {
      setError('Image is too large. Use an image under 1.5 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => updateBlock(blockId, { content: String(reader.result ?? '') })
    reader.readAsDataURL(file)
  }

  async function save() {
    if (!draft) return
    if (!draft.title.trim()) { setError('Give the note a title.'); return }
    if (!draft.verified) { setError('Review and verify the note before saving.'); return }
    if (draft.blocks.some((block) => !block.content.trim())) {
      setError('Remove or fill in empty blocks.')
      return
    }
    setError(null)
    await storeNote({ ...draft, title: draft.title.trim() })
    setDraft(null)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <aside className="card h-fit p-5">
        <h2 className="heading mb-4 text-base">Note category</h2>
        <label className="mb-3 block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">Program</span>
          <select className="input" value={programId} onChange={(event) => handleProgram(event.target.value as ProgramId)}>
            {availablePrograms.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
          </select>
        </label>
        <label className="mb-3 block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">Subject</span>
          <select className="input" value={subjectId} onChange={(event) => handleSubject(event.target.value)}>
            {subjects.map((item) => <option key={item.id} value={item.id}>{item.code} — {item.name}</option>)}
          </select>
        </label>
        <label className="mb-4 block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">Topic (optional)</span>
          <select className="input" value={topicId} onChange={(event) => setTopicId(event.target.value)}>
            <option value="">All topics in subject</option>
            {topics.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="space-y-2">
          <button type="button" className="btn btn-primary w-full !text-xs" onClick={() => void generate()} disabled={busy || bankQuestions.length === 0}>
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <WandSparkles size={14} />}
            {busy ? 'Fetching concepts…' : 'Fetch concepts from bank'}
          </button>
          <button type="button" className="btn btn-secondary w-full !text-xs" onClick={startBlank}>
            <Plus size={14} /> New blank note
          </button>
        </div>
        <p className="mt-2 text-center text-[0.7rem] leading-relaxed text-muted">
          {bankQuestions.length} source questions in this category. Generated notes must be verified before saving.
        </p>

        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-muted">
            Saved notes · {categoryNotes.length}
          </p>
          {categoryNotes.length === 0 ? (
            <p className="text-xs text-muted">No notes in this category yet.</p>
          ) : (
            <div className="space-y-2">
              {categoryNotes.map((note) => (
                <div key={note.id} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 p-2.5">
                  <button type="button" onClick={() => setDraft(note)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-xs font-semibold">{note.title}</span>
                    <span className="block text-[0.65rem] text-muted">
                      {note.blocks.length} blocks · {note.verified ? 'verified' : 'unverified'}
                    </span>
                  </button>
                  <button type="button" onClick={() => void removeNote(note.id)} className="btn btn-ghost size-7 !px-0" title="Delete note">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      <div>
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-500/10 dark:text-rose-300">
            <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}
        {!draft ? (
          <EmptyState icon="📝" title="No note open" description="Fetch concepts from the question bank or start a blank note to begin." />
        ) : (
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Badge tone={draft.source === 'generated' ? 'brand' : 'neutral'}>
                {draft.source === 'generated' ? 'AI fetched' : 'Manual'}
              </Badge>
              {draft.source === 'generated' && (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={draft.verified}
                    onChange={(event) => updateDraft({ verified: event.target.checked })}
                    className="size-4 accent-brand-600"
                  />
                  I verified this content
                </label>
              )}
            </div>

            <input
              className="input mb-4 !text-base !font-semibold"
              value={draft.title}
              onChange={(event) => updateDraft({ title: event.target.value })}
              placeholder="Note title"
            />

            <div className="space-y-3">
              {draft.blocks.map((block) => {
                const Icon = BLOCK_ICONS[block.type]
                return (
                  <div key={block.id} className="rounded-xl border border-line bg-surface-2 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Icon size={14} className="text-brand-500" />
                      <select
                        className="input !w-auto !py-1 !text-xs"
                        value={block.type}
                        onChange={(event) => updateBlock(block.id, { type: event.target.value as NoteBlockType })}
                      >
                        <option value="text">Text</option>
                        <option value="equation">Equation</option>
                        <option value="image">Image</option>
                      </select>
                      <button type="button" onClick={() => setDraft((current) => current ? { ...current, blocks: current.blocks.filter((item) => item.id !== block.id) } : current)} className="btn btn-ghost size-7 !px-0 ml-auto" title="Remove block">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    {block.type === 'image' && (
                      <label className="mb-2 block">
                        <span className="mb-1 block text-[0.65rem] font-semibold text-muted">Upload image (max 1.5 MB)</span>
                        <input type="file" accept="image/*" onChange={(event) => void onImageUpload(block.id, event)} className="input !py-1.5 !text-xs" />
                      </label>
                    )}
                    <textarea
                      className={cn(
                        'input min-h-20 resize-y',
                        block.type === 'equation' && 'font-mono text-sm tracking-wide',
                      )}
                      value={block.content}
                      onChange={(event) => updateBlock(block.id, { content: event.target.value })}
                      placeholder={block.type === 'equation'
                        ? 'e.g. Vrms = Vp / √2'
                        : block.type === 'image'
                          ? 'Image URL or description…'
                          : 'Concept definition or explanation…'}
                    />
                    {block.content.startsWith('data:image/') && (
                      <img src={block.content} alt={block.caption || 'Note image'} className="mt-2 max-h-56 rounded-lg border border-line" />
                    )}
                    <input
                      className="input mt-2 !py-1.5 !text-xs"
                      value={block.caption ?? ''}
                      onChange={(event) => updateBlock(block.id, { caption: event.target.value })}
                      placeholder="Caption (optional)"
                    />
                  </div>
                )
              })}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {(['text', 'equation', 'image'] as NoteBlockType[]).map((type) => {
                const Icon = BLOCK_ICONS[type]
                return (
                  <button key={type} type="button" className="btn btn-secondary !text-xs" onClick={() => setDraft((current) => current ? { ...current, blocks: [...current.blocks, newBlock(type)] } : current)}>
                    <Icon size={13} /> Add {type} box
                  </button>
                )
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)}>Cancel</button>
              <button type="button" className="btn btn-primary ml-auto" onClick={() => void save()} disabled={!draft.verified}>
                <Sparkles size={15} /> Save note
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
