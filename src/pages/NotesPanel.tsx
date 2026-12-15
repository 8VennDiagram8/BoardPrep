import {
  AlertCircle,
  ArrowLeft,
  Check,
  FileImage,
  Folder,
  FolderOpen,
  LoaderCircle,
  Plus,
  Sigma,
  Sparkles,
  Trash2,
  Type,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useState, type ChangeEvent } from 'react'
import { Badge, EmptyState } from '../components/ui'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { requestGeneratedNote } from '../lib/gemini'
import { createId } from '../lib/local'
import type { NoteBlock, NoteBlockType, ProgramId, StudyNote } from '../lib/types'
import { cn } from '../lib/utils'

type Level =
  | { kind: 'subjects' }
  | { kind: 'topics'; subjectId: string }
  | { kind: 'notes'; subjectId: string; topicId: string }

function newBlock(type: NoteBlockType): NoteBlock {
  return { id: `block-${createId()}`, type, content: '', caption: '' }
}

const LABEL_COLORS = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7',
]

const FORMULA_KEYS = [
  '²', '³', 'ⁿ', '₀', '₁', '₂', 'ₙ', '√', '×', '÷', '≈', '≠', '≤', '≥', '±',
  'Ω', 'μ', 'φ', 'Δ', 'Σ', '∫', 'π', 'θ', 'λ', 'ρ', '°', '→', '/', '()', 'ᵏˣ',
]

/** Scientific-calculator style inserts — whole snippets, not just symbols. */
const FORMULA_TEMPLATES = [
  'sin(θ)', 'cos(θ)', 'tan(θ)', 'log(x)', 'ln(x)', 'eˣ', 'exp(x)',
  'd/dx', 'dy/dx', '∂/∂x', '∫ f(x) dx', 'Σ xᵢ', 'lim(x→∞)', '√(x)',
  'x² + C', 'a⁄b', '|x|', '∞', '∝', 'θ =', 'f(x) =', 'Δx', '1⁄√(LC)',
]

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
  '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺',
  'n': 'ⁿ', 'x': 'ˣ', 'k': 'ᵏ', 'i': 'ⁱ', 'a': 'ᵃ', 'b': 'ᵇ',
}

function toSuperscript(value: string): string {
  return value.split('').map((char) => SUPERSCRIPTS[char] ?? char).join('')
}

/** Upright fraction slash for readable, non-italic fractions. */
function uprightFractions(value: string): string {
  return value.replace(/(\S+)\s*\/\s*(\S+)/g, '$1⁄$2')
}

export function NotesPanel() {
  const { catalog, notes, storeNote, removeNote, reorderNotes, availablePrograms } = useApp()
  const { user } = useAuth()
  const [programId, setProgramId] = useState<ProgramId>(() => availablePrograms[0]?.id ?? 'ecele')
  const [level, setLevel] = useState<Level>({ kind: 'subjects' })
  const [draft, setDraft] = useState<StudyNote | null>(null)
  const [labelFilter, setLabelFilter] = useState('all')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const subjects = catalog.subjects.filter((item) => item.programId === programId)
  const activeSubjectId = level.kind === 'subjects' ? '' : level.subjectId
  const activeTopicId = level.kind === 'notes' ? level.topicId : ''
  const topics = catalog.topics.filter((item) => item.subjectId === activeSubjectId)
  const topicNotes = notes.filter((item) =>
    item.programId === programId &&
    item.subjectId === activeSubjectId &&
    item.topicId === activeTopicId,
  )
  const usedLabels = Array.from(new Set(topicNotes.map((item) => item.label).filter(Boolean)))
  const categoryNotes = labelFilter === 'all'
    ? topicNotes
    : topicNotes.filter((item) => item.label === labelFilter)

  async function moveNote(draggedId: string, targetId: string) {
    if (draggedId === targetId) return
    const ids = topicNotes.map((item) => item.id)
    const from = ids.indexOf(draggedId)
    const to = ids.indexOf(targetId)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ...ids.splice(from, 1))
    await reorderNotes(ids)
  }
  const bankQuestions = catalog.questions.filter((item) =>
    item.programId === programId &&
    item.subjectId === activeSubjectId &&
    item.topicId === activeTopicId,
  )

  useEffect(() => {
    if (!lightbox) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightbox])

  function changeProgram(next: ProgramId) {
    setProgramId(next)
    setLevel({ kind: 'subjects' })
    setDraft(null)
  }

  function subjectNoteCount(subjectId: string) {
    return notes.filter((item) => item.programId === programId && item.subjectId === subjectId).length
  }

  function topicNoteCount(topicId: string) {
    return notes.filter((item) =>
      item.programId === programId && item.subjectId === activeSubjectId && item.topicId === topicId,
    ).length
  }

  async function fetchConcepts() {
    setError(null)
    if (bankQuestions.length === 0) {
      setError('No questions in this topic to build notes from.')
      return
    }
    setBusy(true)
    try {
      const generated = await requestGeneratedNote({
        programName: catalog.programs.find((item) => item.id === programId)?.name ?? programId,
        subjectName: catalog.subjects.find((item) => item.id === activeSubjectId)?.name ?? 'Subject',
        topicName: catalog.topics.find((item) => item.id === activeTopicId)?.name ?? 'Topic',
        questions: bankQuestions.map((item) => ({ prompt: item.prompt, explanation: item.explanation })),
      })
      setDraft({
        id: `note-${createId()}`,
        userId: user?.id ?? 'anonymous',
        programId,
        subjectId: activeSubjectId,
        topicId: activeTopicId,
        title: generated.title,
        blocks: generated.blocks.map((block) => ({ ...block, id: `block-${createId()}` })),
        label: catalog.topics.find((item) => item.id === activeTopicId)?.name ?? '',
        labelColor: LABEL_COLORS[0],
        position: notes.filter((item) => item.topicId === activeTopicId).length,
        verified: false,
        source: 'generated',
        createdAt: new Date().toISOString(),
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not fetch concepts.')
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
      subjectId: activeSubjectId,
      topicId: activeTopicId,
      title: '',
      blocks: [newBlock('text')],
      label: '',
      labelColor: LABEL_COLORS[0],
      position: notes.filter((item) => item.topicId === activeTopicId).length,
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

  function addBlock(type: NoteBlockType) {
    setDraft((current) => current ? { ...current, blocks: [...current.blocks, newBlock(type)] } : current)
  }

  function removeBlock(id: string) {
    setDraft((current) => current
      ? { ...current, blocks: current.blocks.filter((block) => block.id !== id) }
      : current)
  }

  async function uploadImage(blockId: string, event: ChangeEvent<HTMLInputElement>) {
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
      setError('Fill in or remove empty blocks.')
      return
    }
    setError(null)
    await storeNote({ ...draft, title: draft.title.trim() })
    setDraft(null)
  }

  const breadcrumb = (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <select
        className="input !w-auto !py-1.5 !text-xs"
        value={programId}
        onChange={(event) => changeProgram(event.target.value as ProgramId)}
      >
        {availablePrograms.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
      </select>
      {level.kind !== 'subjects' && (
        <>
          <span className="text-muted">/</span>
          <button
            type="button"
            className="btn btn-ghost !text-xs"
            onClick={() => setLevel({ kind: 'subjects' })}
          >
            <Folder size={14} /> {catalog.subjects.find((item) => item.id === activeSubjectId)?.name}
          </button>
        </>
      )}
      {level.kind === 'notes' && (
        <>
          <span className="text-muted">/</span>
          <button
            type="button"
            className="btn btn-ghost !text-xs"
            onClick={() => setLevel({ kind: 'topics', subjectId: activeSubjectId })}
          >
            <Folder size={14} /> {catalog.topics.find((item) => item.id === activeTopicId)?.name ?? 'Topic'}
          </button>
        </>
      )}
      {level.kind !== 'subjects' && (
        <button
          type="button"
          className="btn btn-secondary ml-auto !text-xs"
          onClick={() => setLevel(level.kind === 'notes'
            ? { kind: 'topics', subjectId: activeSubjectId }
            : { kind: 'subjects' })}
        >
          <ArrowLeft size={14} /> Back
        </button>
      )}
    </div>
  )

  if (error) {
    return (
      <div>
        {breadcrumb}
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-500/10 dark:text-rose-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
          <button type="button" className="ml-auto font-bold underline" onClick={() => setError(null)}>Dismiss</button>
        </div>
        {draft && <NoteEditor
          draft={draft}
          onDraft={updateDraft}
          onBlock={updateBlock}
          onAdd={addBlock}
          onRemove={removeBlock}
          onUpload={uploadImage}
          onSave={save}
          onCancel={() => setDraft(null)}
        />}
      </div>
    )
  }

  return (
    <div>
      {breadcrumb}

      {draft ? (
        <NoteEditor
          draft={draft}
          onDraft={updateDraft}
          onBlock={updateBlock}
          onAdd={addBlock}
          onRemove={removeBlock}
          onUpload={uploadImage}
          onSave={save}
          onCancel={() => setDraft(null)}
        />
      ) : level.kind === 'subjects' ? (
        <div>
          <h2 className="heading mb-4 text-lg">Subject folders</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {subjects.map((subject) => (
              <button
                key={subject.id}
                type="button"
                onClick={() => setLevel({ kind: 'topics', subjectId: subject.id })}
                className="card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
                  <FolderOpen size={24} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{subject.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {catalog.topics.filter((item) => item.subjectId === subject.id).length} topics · {subjectNoteCount(subject.id)} notes
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : level.kind === 'topics' ? (
        <div>
          <h2 className="heading mb-4 text-lg">Topic folders</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setLevel({ kind: 'notes', subjectId: activeSubjectId, topicId: item.id })
                  setLabelFilter('all')
                }}
                className="card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <Folder size={24} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{item.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{topicNoteCount(item.id)} notes</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary !text-xs" onClick={() => void fetchConcepts()} disabled={busy || bankQuestions.length === 0}>
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <WandSparkles size={14} />}
              {busy ? 'Fetching concepts…' : 'Fetch concepts from bank'}
            </button>
            <button type="button" className="btn btn-secondary !text-xs" onClick={startBlank}>
              <Plus size={14} /> New note
            </button>
            <Badge tone="neutral">{bankQuestions.length} source questions</Badge>
          </div>

          {usedLabels.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-[0.7rem] font-semibold text-muted">Filter by label:</span>
              <button
                type="button"
                onClick={() => setLabelFilter('all')}
                className={cn(
                  'chip',
                  labelFilter === 'all' && 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/10',
                )}
              >
                All
              </button>
              {usedLabels.map((label) => {
                const note = topicNotes.find((item) => item.label === label)
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setLabelFilter(label)}
                    className={cn(
                      'chip',
                      labelFilter === label && 'ring-2 ring-brand-500/30',
                    )}
                    style={{ borderColor: note?.labelColor, color: note?.labelColor }}
                  >
                    <span className="size-2 rounded-full" style={{ backgroundColor: note?.labelColor }} />
                    {label}
                  </button>
                )
              })}
            </div>
          )}

          {categoryNotes.length === 0 ? (
            <EmptyState icon="📝" title="No notes in this topic" description="Fetch concepts from the question bank or create a blank note." />
          ) : (
            <div className="mx-auto max-w-2xl space-y-4">
              {categoryNotes.map((note) => {
                const textBlocks = note.blocks.filter((block) => block.type === 'text')
                const equations = note.blocks.filter((block) => block.type === 'equation')
                const images = note.blocks.filter((block) => block.type === 'image')
                const frameColor = note.label ? note.labelColor : undefined

                const body = (
                  <>
                    <div className="space-y-2">
                      {textBlocks.map((block) => (
                        <p key={block.id} className="text-sm leading-relaxed text-ink/90">
                          {block.content}
                          {block.caption && <span className="ml-2 text-xs text-muted">— {block.caption}</span>}
                        </p>
                      ))}
                    </div>
                    {equations.length > 0 && (
                      <div className="mt-4 border-t border-line pt-3">
                        <p className="mb-2 text-[0.65rem] font-bold uppercase tracking-wider text-muted">Formulas</p>
                        <div className="space-y-2">
                          {equations.map((block) => (
                            <div key={block.id} className="rounded-lg bg-surface-2 p-3 font-mono text-sm not-italic tracking-wide">
                              {uprightFractions(block.content)}
                              {block.caption && <p className="mt-1 font-sans text-xs text-muted">{block.caption}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )

                return (
                  <article
                    key={note.id}
                    draggable={labelFilter === 'all'}
                    onDragStart={() => setDraggingId(note.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      if (draggingId) void moveNote(draggingId, note.id)
                      setDraggingId(null)
                    }}
                    onDragEnd={() => setDraggingId(null)}
                    className={cn(
                      'card cursor-grab overflow-hidden transition active:cursor-grabbing',
                      frameColor && 'border-4',
                      draggingId === note.id && 'opacity-50 ring-2 ring-brand-400',
                    )}
                    style={frameColor ? { borderColor: frameColor } : undefined}
                  >
                    <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
                      <h3 className="heading min-w-0 flex-1 text-base">{note.title}</h3>
                      <div className="ml-auto flex shrink-0 items-center gap-2">
                        {note.label && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border-2 px-2 py-0.5 text-[0.7rem] font-bold"
                            style={{ borderColor: note.labelColor, color: note.labelColor }}
                          >
                            <span className="size-2 rounded-full" style={{ backgroundColor: note.labelColor }} />
                            {note.label}
                          </span>
                        )}
                        <Badge tone={note.verified ? 'success' : 'warning'}>
                          {note.verified ? <Check size={11} /> : null} {note.verified ? 'Verified' : 'Unverified'}
                        </Badge>
                        <Badge tone="neutral">{note.source}</Badge>
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          onClick={() => setDraft(note)}
                          title="Edit note"
                        >
                          <Type size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          onClick={() => void removeNote(note.id)}
                          title="Delete note"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {images.length > 0 ? (
                      <div className="grid md:grid-cols-[1fr_240px]">
                        <div className="p-5">{body}</div>
                        <div className="flex flex-wrap content-start gap-3 border-t border-line bg-surface-2 p-4 md:border-l md:border-t-0">
                          {images.map((block) => (
                            <div key={block.id} className="w-full">
                              {block.content.startsWith('data:image/') || /^https?:\/\//.test(block.content) ? (
                                <button
                                  type="button"
                                  onClick={() => setLightbox({ src: block.content, caption: block.caption })}
                                  className="flex h-40 w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface transition hover:border-brand-400"
                                  title="Click to view full image"
                                >
                                  <img src={block.content} alt={block.caption || 'Note image'} className="h-full w-full object-contain" />
                                </button>
                              ) : (
                                <div className="flex h-40 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface">
                                  <FileImage size={28} className="text-muted" />
                                </div>
                              )}
                              {block.caption && <p className="mt-1 text-center text-[0.7rem] text-muted">{block.caption}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="p-5">{body}</div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
          role="presentation"
        >
          <div
            className="max-h-full w-full max-w-4xl rounded-2xl border border-white/15 bg-surface p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-semibold text-ink">{lightbox.caption || 'Note image'}</p>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="btn btn-secondary !px-3 !py-1.5 !text-xs"
              >
                <X size={15} /> Close
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto rounded-xl bg-bg-soft p-3">
              <img
                src={lightbox.src}
                alt={lightbox.caption || 'Note image'}
                className="max-h-[70vh] max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

type BuilderType = 'fraction' | 'integral' | 'sum' | 'limit' | 'exponent' | 'root'

const BUILDER_FIELDS: Record<BuilderType, Array<{ key: string; label: string; placeholder: string }>> = {
  fraction: [
    { key: 'numerator', label: 'Numerator', placeholder: 'a' },
    { key: 'denominator', label: 'Denominator', placeholder: 'b' },
  ],
  integral: [
    { key: 'expression', label: 'Expression', placeholder: 'f(x)' },
    { key: 'lower', label: 'Lower limit', placeholder: '0' },
    { key: 'upper', label: 'Upper limit', placeholder: '∞' },
    { key: 'variable', label: 'Variable', placeholder: 'x' },
  ],
  sum: [
    { key: 'expression', label: 'Expression', placeholder: 'xᵢ' },
    { key: 'lower', label: 'From', placeholder: '1' },
    { key: 'upper', label: 'To', placeholder: 'n' },
    { key: 'index', label: 'Index', placeholder: 'i' },
  ],
  limit: [
    { key: 'expression', label: 'Expression', placeholder: 'f(x)' },
    { key: 'variable', label: 'Variable', placeholder: 'x' },
    { key: 'approaches', label: 'Approaches', placeholder: '∞' },
  ],
  exponent: [
    { key: 'base', label: 'Base', placeholder: 'x' },
    { key: 'exponent', label: 'Exponent', placeholder: '2' },
  ],
  root: [
    { key: 'radicand', label: 'Radicand', placeholder: 'x' },
    { key: 'index', label: 'Index (optional)', placeholder: 'n' },
  ],
}

/** Box-based builder that assembles formatted notation from user values. */
function FormulaBuilder({ onInsert }: { onInsert: (value: string) => void }) {
  const [type, setType] = useState<BuilderType>('fraction')
  const [values, setValues] = useState<Record<string, string>>({})

  const formatted = (() => {
    const value = (key: string, fallback: string) => values[key]?.trim() || fallback
    switch (type) {
      case 'fraction':
        return `${value('numerator', 'a')}⁄${value('denominator', 'b')}`
      case 'integral':
        return `∫${value('lower', '0')}${values.upper?.trim() ? `..${values.upper.trim()}` : ''} ${value('expression', 'f(x)')} d${value('variable', 'x')}`
      case 'sum':
        return `Σ${value('index', 'i')}=${value('lower', '1')}..${value('upper', 'n')} ${value('expression', 'xᵢ')}`
      case 'limit':
        return `lim(${value('variable', 'x')}→${value('approaches', '∞')}) ${value('expression', 'f(x)')}`
      case 'exponent':
        return `${value('base', 'x')}${toSuperscript(value('exponent', '2'))}`
      case 'root':
        return `${values.index?.trim() ? toSuperscript(values.index.trim()) : ''}√(${value('radicand', 'x')})`
    }
  })()

  return (
    <div className="mt-2 rounded-lg border border-brand-200 bg-brand-50/60 p-2 dark:border-brand-800 dark:bg-brand-500/10">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-[0.65rem] font-semibold text-muted">Formula builder</p>
        <select
          className="input ml-auto !w-auto !py-1 !text-xs"
          value={type}
          onChange={(event) => { setType(event.target.value as BuilderType); setValues({}) }}
        >
          <option value="fraction">Fraction</option>
          <option value="integral">Integral with limits</option>
          <option value="sum">Summation</option>
          <option value="limit">Limit</option>
          <option value="exponent">Exponent</option>
          <option value="root">Root</option>
        </select>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {BUILDER_FIELDS[type].map((field) => (
          <label key={field.key} className="block">
            <span className="mb-0.5 block text-[0.6rem] text-muted">{field.label}</span>
            <input
              className="input !py-1 !text-xs"
              value={values[field.key] ?? ''}
              onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
              placeholder={field.placeholder}
            />
          </label>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1 font-mono text-xs not-italic">
          {formatted}
        </code>
        <button type="button" className="btn btn-primary !px-2 !py-1 !text-xs" onClick={() => onInsert(formatted)}>
          Insert
        </button>
      </div>
    </div>
  )
}

interface NoteEditorProps {
  draft: StudyNote
  onDraft: (patch: Partial<StudyNote>) => void
  onBlock: (id: string, patch: Partial<NoteBlock>) => void
  onAdd: (type: NoteBlockType) => void
  onRemove: (id: string) => void
  onUpload: (id: string, event: ChangeEvent<HTMLInputElement>) => void
  onSave: () => void
  onCancel: () => void
}

/** Stable top-level component so typing does not remount the fields. */
function NoteEditor({
  draft,
  onDraft,
  onBlock,
  onAdd,
  onRemove,
  onUpload,
  onSave,
  onCancel,
}: NoteEditorProps) {
  const textBlocks = draft.blocks.filter((block) => block.type === 'text')
  const equationBlocks = draft.blocks.filter((block) => block.type === 'equation')
  const imageBlocks = draft.blocks.filter((block) => block.type === 'image')

  function insertAtCursor(blockId: string, value: string) {
    const element = document.getElementById(`note-block-${blockId}`) as HTMLTextAreaElement | null
    const block = draft.blocks.find((item) => item.id === blockId)
    if (!element || !block) return
    const start = element.selectionStart ?? block.content.length
    const end = element.selectionEnd ?? start
    onBlock(blockId, { content: block.content.slice(0, start) + value + block.content.slice(end) })
    requestAnimationFrame(() => {
      element.focus()
      element.setSelectionRange(start + value.length, start + value.length)
    })
  }

  function blockField(block: NoteBlock, type: 'text' | 'equation') {
    return (
      <div key={block.id} className="rounded-lg border border-line bg-surface-2 p-3">
        <div className="mb-2 flex items-center gap-2">
          {type === 'equation' ? <Sigma size={14} className="text-brand-500" /> : <Type size={14} className="text-brand-500" />}
          <span className="text-[0.7rem] font-semibold capitalize">{type}</span>
          <button type="button" className="btn btn-ghost ml-auto size-6 !px-0" onClick={() => onRemove(block.id)} title="Remove block">
            <Trash2 size={12} />
          </button>
        </div>
        <textarea
          id={`note-block-${block.id}`}
          className={cn('input min-h-16 resize-y', type === 'equation' && 'font-mono text-sm')}
          value={block.content}
          onChange={(event) => onBlock(block.id, { content: event.target.value })}
          placeholder={type === 'equation' ? 'e.g. Vrms = Vp / √2' : 'Concept or explanation…'}
        />
        {type === 'equation' && (
          <div className="mt-2 rounded-lg border border-line bg-surface p-2">
            <p className="mb-1.5 text-[0.65rem] font-semibold text-muted">Symbols</p>
            <div className="flex flex-wrap gap-1">
              {FORMULA_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => insertAtCursor(block.id, key)}
                  className="min-w-7 rounded-md border border-line bg-surface-2 px-1.5 py-1 font-mono text-xs hover:border-brand-400"
                  title={`Insert ${key}`}
                >
                  {key}
                </button>
              ))}
            </div>
            <p className="mb-1.5 mt-2 text-[0.65rem] font-semibold text-muted">Scientific keys</p>
            <div className="flex flex-wrap gap-1">
              {FORMULA_TEMPLATES.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => insertAtCursor(block.id, key)}
                  className="rounded-md border border-line bg-brand-50 px-2 py-1 font-mono text-xs text-brand-700 hover:border-brand-400 dark:bg-brand-500/10 dark:text-brand-300"
                  title={`Insert ${key}`}
                >
                  {key}
                </button>
              ))}
            </div>
            <FormulaBuilder onInsert={(value) => insertAtCursor(block.id, value)} />
          </div>
        )}
        <input
          className="input mt-2 !py-1 !text-xs"
          value={block.caption ?? ''}
          onChange={(event) => onBlock(block.id, { caption: event.target.value })}
          placeholder="Caption (optional)"
        />
      </div>
    )
  }

  return (
    <section
      className={cn('card overflow-hidden', draft.label && 'border-4')}
      style={draft.label ? { borderColor: draft.labelColor } : undefined}
    >
      <div className="grid md:grid-cols-[1fr_300px]">
        <div className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge tone={draft.source === 'generated' ? 'brand' : 'neutral'}>
              <Sparkles size={11} /> {draft.source === 'generated' ? 'AI fetched' : 'Manual'}
            </Badge>
            {draft.source === 'generated' && (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={draft.verified}
                  onChange={(event) => onDraft({ verified: event.target.checked })}
                  className="size-4 accent-brand-600"
                />
                I verified this content
              </label>
            )}
          </div>
          <input
            className="input mb-3 !text-base !font-semibold"
            value={draft.title}
            onChange={(event) => onDraft({ title: event.target.value })}
            placeholder="Note title"
          />

          <div className="mb-4 rounded-lg border border-line bg-surface-2 p-3">
            <p className="mb-1.5 text-[0.7rem] font-semibold text-muted">Label / subtopic tag</p>
            <input
              className="input !py-1.5 !text-xs"
              value={draft.label ?? ''}
              onChange={(event) => onDraft({ label: event.target.value })}
              placeholder="e.g. Wave propagation"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[0.65rem] text-muted">Colour</span>
              {LABEL_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => onDraft({ labelColor: color })}
                  className={cn(
                    'size-6 rounded-full border-2 transition',
                    (draft.labelColor ?? LABEL_COLORS[0]) === color ? 'border-ink' : 'border-transparent',
                  )}
                  style={{ backgroundColor: color }}
                  title={`Use ${color}`}
                />
              ))}
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">Text</p>
              <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('text')}>
                <Plus size={12} /> Add text
              </button>
            </div>
            <div className="space-y-2">
              {textBlocks.length === 0
                ? <p className="text-xs text-muted">No text blocks.</p>
                : textBlocks.map((block) => blockField(block, 'text'))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">Formulas</p>
              <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('equation')}>
                <Plus size={12} /> Add formula
              </button>
            </div>
            <div className="space-y-2">
              {equationBlocks.length === 0
                ? <p className="text-xs text-muted">No formula blocks.</p>
                : equationBlocks.map((block) => blockField(block, 'equation'))}
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-line pt-4">
            <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
            <button type="button" className="btn btn-primary ml-auto" onClick={onSave} disabled={!draft.verified}>
              <Check size={15} /> Save note
            </button>
          </div>
        </div>

        <div className="border-t border-line bg-surface-2 p-5 md:border-l md:border-t-0">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">Images</p>
            <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('image')}>
              <Plus size={12} /> Add image
            </button>
          </div>
          {imageBlocks.length === 0 ? (
            <p className="text-xs text-muted">No image blocks. Add one if a diagram helps.</p>
          ) : (
            <div className="space-y-3">
              {imageBlocks.map((block) => (
                <div key={block.id} className="rounded-lg border border-line bg-surface p-3">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(event) => onUpload(block.id, event)}
                    className="input !py-1.5 !text-xs"
                  />
                  <input
                    className="input mt-2 !py-1.5 !text-xs"
                    value={block.content.startsWith('data:') ? '' : block.content}
                    onChange={(event) => onBlock(block.id, { content: event.target.value })}
                    placeholder="Or paste an image URL / description"
                  />
                  {(block.content.startsWith('data:image/') || /^https?:\/\//.test(block.content)) && (
                    <img src={block.content} alt={block.caption || 'Note image'} className="mt-2 max-h-40 w-full rounded-lg object-contain" />
                  )}
                  <input
                    className="input mt-2 !py-1 !text-xs"
                    value={block.caption ?? ''}
                    onChange={(event) => onBlock(block.id, { caption: event.target.value })}
                    placeholder="Caption (optional)"
                  />
                  <button type="button" className="btn btn-ghost mt-2 !text-xs" onClick={() => onRemove(block.id)}>
                    <Trash2 size={12} /> Remove image
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
