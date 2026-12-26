import {
  BookMarked,
  Check,
  LoaderCircle,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { digestTextbookPdf } from '../lib/gemini'
import { createId } from '../lib/local'
import type { ProgramId, SourceTextbook } from '../lib/types'
import { cn } from '../lib/utils'
import { Badge } from './ui'

const MAX_TEXTBOOK_FILE_BYTES = 20 * 1024 * 1024
const MAX_REFERENCE_CHARS = 12_000

/** A textbook that was imported from a PDF and is waiting to be categorized. */
interface ImportDraft {
  id: string
  userId: string
  title: string
  author: string
  edition: string
  /** Empty string means "All programs"/"All subjects". */
  programId: string
  subjectId: string
  referenceText: string
  fileName?: string
  createdAt: string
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

/** Settings section for importing PDF textbooks and selecting them as references. */
export function SourceTextbooksSection() {
  const {
    catalog,
    sourceTextbooks,
    selectedTextbookIds,
    setSelectedTextbookIds,
    saveSourceTextbook,
    deleteSourceTextbook,
  } = useApp()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [pending, setPending] = useState<ImportDraft | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)

  const selected = new Set(selectedTextbookIds)

  function toggleSelection(id: string) {
    const next = selected.has(id)
      ? selectedTextbookIds.filter((item) => item !== id)
      : [...selectedTextbookIds, id]
    setSelectedTextbookIds(next)
  }

  async function handleSavePending() {
    if (!pending) return
    const title = pending.title.trim()
    const referenceText = pending.referenceText.trim()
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
      id: pending.id,
      userId: pending.userId,
      title,
      author: pending.author.trim(),
      edition: pending.edition.trim(),
      programId: pending.programId ? (pending.programId as ProgramId) : null,
      subjectId: pending.subjectId || null,
      referenceText: referenceText.slice(0, MAX_REFERENCE_CHARS),
      fileName: pending.fileName,
      createdAt: pending.createdAt,
    }
    await saveSourceTextbook(item)
    if (!selected.has(item.id)) setSelectedTextbookIds([...selectedTextbookIds, item.id])
    setPending(null)
    setNotice(`Saved "${item.title}" and selected it as a reference.`)
  }

  async function handlePdfFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    if (file.size > MAX_TEXTBOOK_FILE_BYTES) {
      setError('Textbook file is too large. Please use a file under 20 MB.')
      return
    }
    try {
      setReading(true)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const digest = await digestTextbookPdf(file.name, bytesToBase64(bytes))
      if (!digest.trim()) {
        setError('No usable reference content was found in that PDF.')
        return
      }
      const title = file.name.replace(/\.pdf$/i, '').trim() || 'Imported textbook'
      setPending({
        id: `textbook-${createId()}`,
        userId: user?.id ?? 'anonymous',
        title,
        author: '',
        edition: '',
        programId: '',
        subjectId: '',
        referenceText: digest.slice(0, MAX_REFERENCE_CHARS),
        fileName: file.name,
        createdAt: new Date().toISOString(),
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read that file.')
    } finally {
      setReading(false)
    }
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

      {!pending && (
        <button
          type="button"
          className="btn btn-secondary mb-4 w-full !text-xs"
          disabled={reading}
          onClick={() => pdfInput.current?.click()}
        >
          {reading ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />}
          {reading ? 'Reading PDF…' : 'Import PDF'}
        </button>
      )}
      {pending ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="heading text-sm">Categorize “{pending.title}”</h3>
            <button type="button" className="btn btn-ghost !px-2 !py-1 !text-xs" onClick={() => setPending(null)}>
              <X size={13} /> Cancel
            </button>
          </div>
          <p className="text-[0.7rem] text-muted">
            Extracted a study reference digest from {pending.fileName ?? 'the PDF'}.
          </p>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">Program</span>
            <select
              className="input"
              value={pending.programId}
              onChange={(event) => setPending({ ...pending, programId: event.target.value, subjectId: '' })}
            >
              <option value="">All programs</option>
              {catalog.programs.map((item) => (
                <option key={item.id} value={item.id}>{item.code} — {item.shortName}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">Subject</span>
            <select
              className="input"
              value={pending.subjectId}
              onChange={(event) => setPending({ ...pending, subjectId: event.target.value })}
            >
              <option value="">All subjects</option>
              {catalog.subjects
                .filter((item) => !pending.programId || item.programId === pending.programId)
                .map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
            </select>
          </label>
          <button type="button" className="btn btn-primary w-full" onClick={() => void handleSavePending()}>
            <Check size={15} /> Save textbook
          </button>
        </div>
      ) : sourceTextbooks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
          No source textbooks yet. Import a PDF to extract a study reference digest, then categorize it by program and subject.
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
      <input
        ref={pdfInput}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(event) => void handlePdfFile(event)}
      />
    </>
  )
}
