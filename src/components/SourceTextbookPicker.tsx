import {
  BookMarked,
  Check,
  FileText,
  LoaderCircle,
  Plus,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { digestStoredTextbook, uploadTextbookPdf } from '../lib/gemini'
import type { ProgramId, SourceTextbook } from '../lib/types'
import { cn } from '../lib/utils'
import { Badge } from './ui'

const MAX_TEXTBOOK_FILE_BYTES = 2_800_000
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
  filePath?: string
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

/** Base64-encode bytes without pulling pdf-lib into the main bundle. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}

/** Compact status shown in Flashcards, Question Bank and Notes; management lives in Settings. */
export function SourceTextbookStatus() {
  const { sourceTextbooks, selectedTextbookIds } = useApp()
  return (
    <Link
      to="/settings#source-textbooks"
      className={cn(
        'chip !py-1 text-[0.7rem] transition hover:border-brand-400',
        selectedTextbookIds.length > 0 && 'border-brand-500 text-brand-700 dark:text-brand-300',
      )}
      title="Manage and select source textbooks in Settings"
    >
      <BookMarked size={12} />
      {selectedTextbookIds.length > 0
        ? `${selectedTextbookIds.length} source textbook${selectedTextbookIds.length === 1 ? '' : 's'} · Manage`
        : sourceTextbooks.length > 0
          ? 'Select textbooks in Settings'
          : 'Add source textbooks in Settings'}
    </Link>
  )
}

/** Settings section for storing, editing and selecting textbook references. */
export function SourceTextbooksSection() {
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
          title: book.title,
          author: book.author,
          edition: book.edition,
          programId: book.programId ?? '',
          subjectId: book.subjectId ?? '',
          referenceText: book.referenceText,
          fileName: book.fileName,
          filePath: book.filePath,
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
        // Store the PDF to Supabase Storage first, then read it back server-side for the digest.
        const uploaded = await uploadTextbookPdf(file.name, bytesToBase64(bytes))
        const digest = await digestStoredTextbook(uploaded.path)
        if (!digest.trim()) {
          setError('No usable reference content was found in that PDF.')
          return
        }
        setDraft((current) => ({
          ...(current ?? emptyDraft),
          title: current?.title || file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ') || 'Imported textbook',
          fileName: file.name,
          filePath: uploaded.path,
          referenceText: digest.slice(0, MAX_REFERENCE_CHARS),
        }))
        setNotice(`Stored "${file.name}" in storage and extracted a study reference digest.`)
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
      setError('Add key topics, formulas or excerpts — or upload a PDF — so AI can use this reference.')
      return
    }
    setError(null)
    const item: SourceTextbook = {
      id: draft.id ?? `textbook-${crypto.randomUUID()}`,
      userId: user?.id ?? 'anonymous',
      title,
      author: draft.author.trim(),
      edition: draft.edition.trim(),
      programId: draft.programId || null,
      subjectId: draft.subjectId || null,
      referenceText: referenceText.slice(0, MAX_REFERENCE_CHARS),
      fileName: draft.fileName,
      filePath: draft.filePath,
      createdAt: draft.createdAt ?? new Date().toISOString(),
    }
    await saveSourceTextbook(item)
    if (!selected.has(item.id)) setSelectedTextbookIds([...selectedTextbookIds, item.id])
    setDraft(null)
    setNotice(`Saved "${item.title}" and selected it as a reference.`)
  }

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <BookMarked size={19} />
        </span>
        <div>
          <h2 className="heading text-base">Source textbooks</h2>
          <p className="text-xs text-muted">
            Stored textbooks ground 70% of AI concept cards, practice/mock questions and summary notes. Selected books are shared across Flashcards, Question Bank and Notes.
          </p>
        </div>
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
            <div className="space-y-2">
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
          <p className="mt-3 text-xs text-muted">
            {selectedTextbookIds.length} selected as active references for concept cards, practice/mock questions and summary notes.
          </p>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="text-xs text-muted">{selectedTextbookIds.length} selected as active references</span>
            <button type="button" className="btn btn-primary !text-xs" onClick={() => setDraft(null)}>
              Done
            </button>
          </div>
        </>
      )}
    </>
  )
}