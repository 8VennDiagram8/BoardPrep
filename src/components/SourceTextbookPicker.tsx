import {
  BookMarked,
  Check,
  FileText,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { digestTextbookPdf } from '../lib/gemini'
import { createId } from '../lib/local'
import type { ProgramId, SourceTextbook } from '../lib/types'
import { cn } from '../lib/utils'
import { Badge } from './ui'

const MAX_TEXTBOOK_FILE_BYTES = 2_800_000

/** Base64-encode bytes without pulling pdf-lib into the main bundle. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}
const MAX_REFERENCE_CHARS = 12_000

interface Draft {
  id?: string
  title: string
  author: string
  edition: string
  programId: ProgramId | ''
  subjectId: string
  referenceText: string
  fileName?: string
  createdAt?: string
}

const emptyDraft: Draft = {
  title: '',
  author: '',
  edition: '',
  programId: '',
  subjectId: '',
  referenceText: '',
}

/** Trigger button shown in Flashcards, Question Bank and Notes. */
export function SourceTextbookButton({ label = 'Source textbooks' }: { label?: string }) {
  const { sourceTextbooks, selectedTextbookIds } = useApp()
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className={cn(
          'btn btn-secondary !text-xs',
          selectedTextbookIds.length > 0 && 'border-brand-500 text-brand-700 dark:text-brand-300',
        )}
        onClick={() => setOpen(true)}
        title="Manage and select source textbooks used by AI generation"
      >
        <BookMarked size={14} />
        {label}
        <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[0.65rem] font-bold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">
          {selectedTextbookIds.length}/{sourceTextbooks.length}
        </span>
      </button>
      {open && <SourceTextbookModal onClose={() => setOpen(false)} />}
    </>
  )
}

/** Modal for storing, editing, selecting and deleting textbook references. */
function SourceTextbookModal({ onClose }: { onClose: () => void }) {
  const {
    catalog,
    availablePrograms,
    sourceTextbooks,
    selectedTextbookIds,
    setSelectedTextbookIds,
    saveSourceTextbook,
    deleteSourceTextbook,
  } = useApp()
  const { user } = useAuth()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const pdfInput = useRef<HTMLInputElement>(null)
  const textInput = useRef<HTMLInputElement>(null)

  const selected = new Set(selectedTextbookIds)

  function toggleSelection(id: string) {
    const next = selected.has(id)
      ? selectedTextbookIds.filter((item) => item !== id)
      : [...selectedTextbookIds, id]
    setSelectedTextbookIds(next)
  }

  function openEditor(book?: SourceTextbook) {
    setError(null)
    setNotice(null)
    setDraft(book
      ? {
          id: book.id,
          title: book.title,
          author: book.author,
          edition: book.edition,
          programId: book.programId ?? '',
          subjectId: book.subjectId ?? '',
          referenceText: book.referenceText,
          fileName: book.fileName,
          createdAt: book.createdAt,
        }
      : { ...emptyDraft })
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>, kind: 'pdf' | 'text') {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    if (file.size > MAX_TEXTBOOK_FILE_BYTES) {
      setError('Textbook file is too large. Please use a file under 2.8 MB.')
      return
    }
    try {
      if (kind === 'text') {
        const content = (await file.text()).slice(0, MAX_REFERENCE_CHARS)
        if (!content.trim()) {
          setError('That text file is empty.')
          return
        }
        setDraft((current) => ({
          ...(current ?? emptyDraft),
          title: current?.title || file.name.replace(/\.(txt|md)$/i, '').replace(/[_-]+/g, ' '),
          fileName: file.name,
          referenceText: content,
        }))
        setNotice(`Loaded ${content.length.toLocaleString()} characters from ${file.name}.`)
      } else {
        setReading(true)
        const bytes = new Uint8Array(await file.arrayBuffer())
        const digest = await digestTextbookPdf(file.name, bytesToBase64(bytes))
        if (!digest.trim()) {
          setError('No usable reference content was found in that PDF.')
          return
        }
        setDraft((current) => ({
          ...(current ?? emptyDraft),
          title: current?.title || file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '),
          fileName: file.name,
          referenceText: digest.slice(0, MAX_REFERENCE_CHARS),
        }))
        setNotice(`Extracted a study reference digest from ${file.name}. Review it before saving.`)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that file.')
    } finally {
      setReading(false)
    }
  }

  async function handleSave() {
    if (!draft) return
    const title = draft.title.trim()
    const referenceText = draft.referenceText.trim()
    if (!title) {
      setError('Enter a textbook title.')
      return
    }
    if (!referenceText) {
      setError('Add key topics, formulas or excerpts — or upload a PDF/.txt file — so AI can use this reference.')
      return
    }
    setError(null)
    const item: SourceTextbook = {
      id: draft.id ?? `textbook-${createId()}`,
      userId: user?.id ?? 'anonymous',
      title,
      author: draft.author.trim(),
      edition: draft.edition.trim(),
      programId: draft.programId || null,
      subjectId: draft.subjectId || null,
      referenceText: referenceText.slice(0, MAX_REFERENCE_CHARS),
      fileName: draft.fileName,
      createdAt: draft.createdAt ?? new Date().toISOString(),
    }
    await saveSourceTextbook(item)
    if (!selected.has(item.id)) setSelectedTextbookIds([...selectedTextbookIds, item.id])
    setDraft(null)
    setNotice(`Saved "${item.title}" and selected it as a reference.`)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Source textbooks"
        className="animate-pop-in my-6 w-full max-w-2xl rounded-2xl border border-line bg-surface p-5 shadow-2xl sm:p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="heading flex items-center gap-2 text-lg">
              <BookMarked size={18} className="text-brand-500" /> Source textbooks
            </h2>
            <p className="mt-1 text-xs text-muted">
              Selected textbooks ground AI concept cards, generated practice/mock questions, PDF scraping and summary notes.
            </p>
          </div>
          <button type="button" className="btn btn-ghost size-7 !px-0" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-lg border border-rose-400 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-3 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {draft ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="heading text-sm">{draft.id ? 'Edit textbook' : 'Add source textbook'}</h3>
              <button type="button" className="btn btn-ghost !px-2 !py-1 !text-xs" onClick={() => setDraft(null)}>
                <X size={13} /> Cancel
              </button>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">Title *</span>
              <input
                className="input"
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                placeholder="e.g. Electronic Devices and Circuit Theory"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Author</span>
                <input
                  className="input"
                  value={draft.author}
                  onChange={(event) => setDraft({ ...draft, author: event.target.value })}
                  placeholder="e.g. Robert L. Boylestad"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Edition</span>
                <input
                  className="input"
                  value={draft.edition}
                  onChange={(event) => setDraft({ ...draft, edition: event.target.value })}
                  placeholder="e.g. 11th edition"
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Program (optional)</span>
                <select
                  className="input"
                  value={draft.programId}
                  onChange={(event) =>
                    setDraft({ ...draft, programId: event.target.value as ProgramId | '', subjectId: '' })
                  }
                >
                  <option value="">All programs</option>
                  {availablePrograms.map((item) => (
                    <option key={item.id} value={item.id}>{item.code} — {item.shortName}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Subject (optional)</span>
                <select
                  className="input"
                  value={draft.subjectId}
                  onChange={(event) => setDraft({ ...draft, subjectId: event.target.value })}
                >
                  <option value="">All subjects</option>
                  {catalog.subjects
                    .filter((item) => !draft.programId || item.programId === draft.programId)
                    .map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted">
                <span>Reference content (outline, key formulas, definitions, excerpts) *</span>
                <span className="font-normal">{draft.referenceText.length.toLocaleString()} / {MAX_REFERENCE_CHARS.toLocaleString()}</span>
              </span>
              <textarea
                className="input min-h-[160px] resize-y font-normal leading-relaxed"
                value={draft.referenceText}
                onChange={(event) =>
                  setDraft({ ...draft, referenceText: event.target.value.slice(0, MAX_REFERENCE_CHARS) })
                }
                placeholder="Paste chapter outlines, formulas, definitions, tables or notes from this textbook…"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={pdfInput}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(event) => void handleFile(event, 'pdf')}
              />
              <input
                ref={textInput}
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                className="hidden"
                onChange={(event) => void handleFile(event, 'text')}
              />
              <button
                type="button"
                className="btn btn-secondary !text-xs"
                disabled={reading}
                onClick={() => pdfInput.current?.click()}
              >
                {reading ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />}
                {reading ? 'Reading PDF…' : 'Extract digest from PDF'}
              </button>
              <button
                type="button"
                className="btn btn-secondary !text-xs"
                disabled={reading}
                onClick={() => textInput.current?.click()}
              >
                <FileText size={14} /> Import .txt / .md
              </button>
              <span className="text-[0.7rem] text-muted">PDFs under 2.8 MB · extracted digest is stored as text</span>
            </div>
            <button type="button" className="btn btn-primary w-full" disabled={reading} onClick={() => void handleSave()}>
              <Check size={15} /> Save textbook
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="btn btn-secondary mb-4 w-full !text-xs" onClick={() => openEditor()}>
              <Plus size={14} /> Add source textbook
            </button>
            {sourceTextbooks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
                No source textbooks yet. Add a textbook with key formulas and outlines, or upload a PDF to extract a digest.
              </div>
            ) : (
              <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
                {sourceTextbooks.map((book) => {
                  const isSelected = selected.has(book.id)
                  const program = book.programId ? catalog.programs.find((item) => item.id === book.programId) : null
                  const subject = book.subjectId ? catalog.subjects.find((item) => item.id === book.subjectId) : null
                  return (
                    <div
                      key={book.id}
                      className={cn(
                        'flex items-start gap-3 rounded-xl border p-3 transition',
                        isSelected ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-500/10' : 'border-line bg-surface-2',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSelection(book.id)}
                        className={cn(
                          'mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 transition',
                          isSelected
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-line bg-surface text-transparent hover:border-brand-400',
                        )}
                        aria-label={isSelected ? `Deselect ${book.title}` : `Select ${book.title}`}
                      >
                        <Check size={13} strokeWidth={3} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{book.title}</p>
                        <p className="truncate text-[0.7rem] text-muted">
                          {[book.author, book.edition, book.fileName].filter(Boolean).join(' · ') || 'Manual reference'}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {program && <Badge tone="brand">{program.code}</Badge>}
                          {subject && <Badge tone="neutral">{subject.name}</Badge>}
                          <Badge tone="neutral">{book.referenceText.length.toLocaleString()} chars</Badge>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          title="Edit textbook"
                          onClick={() => openEditor(book)}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          title="Delete textbook"
                          onClick={() => void deleteSourceTextbook(book.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
              <span className="text-xs text-muted">{selectedTextbookIds.length} selected as active references</span>
              <button type="button" className="btn btn-primary !text-xs" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
