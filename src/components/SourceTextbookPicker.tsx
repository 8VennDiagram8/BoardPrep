import {
  BookMarked,
  Check,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import {
  digestTextbookBatch,
  requestSignedTextbookDownload,
  requestSignedTextbookUpload,
  uploadTextbookPdf,
} from '../lib/gemini'
import { supabase } from '../lib/supabase'
import type { ProgramId, SourceTextbook } from '../lib/types'
import { cn } from '../lib/utils'
import { Badge } from './ui'

const DIRECT_UPLOAD_LIMIT_BYTES = 2_800_000
const MAX_TEXTBOOK_FILE_BYTES = 200 * 1024 * 1024
const MAX_REFERENCE_CHARS = 120_000
const DIGEST_MAX_PAGES_PER_BATCH = 10
const DIGEST_MAX_CHUNK_BYTES = 2_600_000
const STORAGE_BUCKET = 'studdi-textbooks'

/** Base64-encode bytes without pulling pdf-lib into the main bundle. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}

function titleFromFileName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported textbook'
}

/** Merge batch digests while deduplicating repeated lines. */
function mergeDigestLines(parts: string[]): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const part of parts) {
    for (const raw of part.split('\n')) {
      const line = raw.trim()
      if (line && !seen.has(line)) {
        seen.add(line)
        lines.push(line)
      }
    }
  }
  return lines.join('\n').slice(0, MAX_REFERENCE_CHARS)
}

/** Retry transient Gemini overload/timeout errors up to 2 times for a page batch. */
async function digestBatchWithRetry(
  input: { fileName: string; fileData: string; pageRange: string },
  signal: AbortSignal,
  attempt = 0,
): Promise<string> {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
  try {
    return await digestTextbookBatch(input, signal)
  } catch (cause) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
    const message = cause instanceof Error ? cause.message : ''
    const transient = /high demand|overloaded|resource exhausted|rate limit|too many requests|429|503|timed out|timeout/i.test(message)
    if (attempt >= 2 || !transient) throw cause
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
    return digestBatchWithRetry(input, signal, attempt + 1)
  }
}

/** Upload raw PDF to Supabase Storage first so digestion reads the stored object. */
async function storePdfInSupabase(file: File): Promise<{ id: string; path: string }> {
  if (file.size <= DIRECT_UPLOAD_LIMIT_BYTES) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    return uploadTextbookPdf(file.name, bytesToBase64(bytes))
  }
  if (!supabase) {
    throw new Error('Large PDFs (over 2.8 MB) require Supabase to be configured.')
  }
  const signed = await requestSignedTextbookUpload(file.name)
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .uploadToSignedUrl(signed.path, signed.token, file, {
      contentType: 'application/pdf',
    })
  if (error) {
    throw new Error(`Could not store "${file.name}" in Supabase Storage: ${error.message}`)
  }
  return { id: signed.id, path: signed.path }
}

/** Compact status shown in Flashcards, Question Bank and Notes; management lives in Settings. */
export function SourceTextbookStatus({ matchedCount }: { matchedCount?: number }) {
  const { sourceTextbooks, selectedTextbookIds } = useApp()
  const count = matchedCount ?? selectedTextbookIds.length
  return (
    <Link
      to="/settings#source-textbooks"
      className={cn(
        'chip !py-1 text-[0.7rem] transition hover:border-brand-400',
        count > 0 && 'border-brand-500 text-brand-700 dark:text-brand-300',
      )}
      title="Manage and select source textbooks in Settings"
    >
      <BookMarked size={12} />
      {count > 0
        ? `${count} source textbook${count === 1 ? '' : 's'} (70%) · Manage`
        : sourceTextbooks.length > 0
          ? 'Select textbooks in Settings'
          : 'Import PDF in Settings'}
    </Link>
  )
}

/** Settings section: Program & Topic organizer + PDF import (stored in Supabase first, batch-digested). */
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
  const [programFilter, setProgramFilter] = useState<ProgramId | ''>('')
  const [topicFilter, setTopicFilter] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [progressPct, setProgressPct] = useState<number | null>(null)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const selected = useMemo(() => new Set(selectedTextbookIds), [selectedTextbookIds])

  // Group available topics by subject for the selected program.
  const topicGroups = useMemo(() => {
    const subjects = catalog.subjects.filter((subject) =>
      programFilter
        ? subject.programId === programFilter
        : availablePrograms.some((program) => program.id === subject.programId),
    )
    return subjects
      .map((subject) => ({
        subject,
        topics: catalog.topics.filter((topic) => topic.subjectId === subject.id),
      }))
      .filter((group) => group.topics.length > 0)
  }, [catalog.subjects, catalog.topics, programFilter, availablePrograms])

  const filteredTextbooks = useMemo(
    () =>
      sourceTextbooks.filter((book) => {
        if (programFilter && book.programId !== programFilter) return false
        if (topicFilter && book.topicId !== topicFilter) return false
        return true
      }),
    [sourceTextbooks, programFilter, topicFilter],
  )

  function toggleSelection(id: string) {
    const next = selected.has(id)
      ? selectedTextbookIds.filter((item) => item !== id)
      : [...selectedTextbookIds, id]
    setSelectedTextbookIds(next)
  }

  function handleProgramChange(next: ProgramId | '') {
    setProgramFilter(next)
    if (topicFilter) {
      const topic = catalog.topics.find((item) => item.id === topicFilter)
      if (!topic || (next && topic.programId !== next)) {
        setTopicFilter('')
      }
    }
  }

  function handleTopicChange(next: string) {
    setTopicFilter(next)
    if (next && !programFilter) {
      const topic = catalog.topics.find((item) => item.id === next)
      if (topic) setProgramFilter(topic.programId)
    }
  }

  /**
   * Streams through every page of the PDF in adaptive batches (up to 10 pages,
   * automatically shrinking to fit under serverless body limits), saving each
   * merged batch progressively into Supabase.
   */
  async function digestPdfInBatches(
    record: SourceTextbook,
    bytes: Uint8Array,
    fileName: string,
    signal: AbortSignal,
  ): Promise<{ totalPages: number; failedRanges: string[]; savedChars: number; cancelled: boolean }> {
    const { buildAdaptivePdfBatch, loadPdfDocument, toBase64 } = await import('../lib/pdf')
    const { doc, pageCount } = await loadPdfDocument(bytes)

    const digests: string[] = record.referenceText.trim() ? [record.referenceText.trim()] : []
    const failedRanges: string[] = []
    let index = 0
    let autoSelected = selected.has(record.id)
    let savedChars = record.referenceText.trim().length
    let cancelled = false

    while (index < pageCount) {
      if (signal.aborted) {
        cancelled = true
        break
      }
      const batch = await buildAdaptivePdfBatch(
        doc,
        index,
        pageCount,
        DIGEST_MAX_PAGES_PER_BATCH,
        DIGEST_MAX_CHUNK_BYTES,
      )
      const range = `${batch.startPage}-${batch.endPage}`
      const pct = Math.round((index / pageCount) * 100)
      setStatus(`Digesting pages ${batch.startPage}–${batch.endPage} of ${pageCount} (${pct}%)…`)
      setProgressPct(pct)

      if (batch.oversized) {
        failedRanges.push(`${range} (page too large)`)
        index = batch.nextIndex
        continue
      }

      try {
        const chunkDigest = await digestBatchWithRetry(
          { fileName, fileData: toBase64(batch.bytes), pageRange: range },
          signal,
        )
        if (chunkDigest.trim()) {
          digests.push(chunkDigest.trim())
          const merged = mergeDigestLines(digests)
          savedChars = merged.length
          await saveSourceTextbook({ ...record, referenceText: merged })
          if (!autoSelected) {
            autoSelected = true
            setSelectedTextbookIds([...new Set([...selectedTextbookIds, record.id])])
          }
        }
      } catch (cause) {
        if (signal.aborted) {
          cancelled = true
          break
        }
        console.warn(`[Studdi] Textbook digest failed for pages ${range}.`, cause)
        failedRanges.push(range)
      }

      index = batch.nextIndex
      setProgressPct(Math.round((index / pageCount) * 100))
    }

    return { totalPages: pageCount, failedRanges, savedChars, cancelled }
  }

  async function handlePdfFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    setProgressPct(null)

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please choose a PDF file.')
      return
    }
    if (file.size > MAX_TEXTBOOK_FILE_BYTES) {
      setError('Textbook PDF is too large. Maximum size is 200 MB.')
      return
    }

    const chosenTopic = topicFilter ? catalog.topics.find((item) => item.id === topicFilter) : null
    const programId = chosenTopic?.programId ?? (programFilter || null)
    const subjectId = chosenTopic?.subjectId ?? null
    const topicId = chosenTopic?.id ?? null

    const controller = new AbortController()
    abortRef.current = controller
    let storedRecord: SourceTextbook | null = null

    try {
      // 1. Store the raw PDF in Supabase Storage first.
      setStatus(`Uploading "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB) to Supabase…`)
      const uploaded = await storePdfInSupabase(file)

      // 2. Save the textbook record in Supabase right away with its storage path.
      storedRecord = {
        id: uploaded.id || `tbx-${crypto.randomUUID()}`,
        userId: user?.id ?? 'anonymous',
        title: titleFromFileName(file.name),
        author: '',
        edition: '',
        programId,
        subjectId,
        topicId,
        referenceText: '',
        fileName: file.name,
        filePath: uploaded.path,
        createdAt: new Date().toISOString(),
      }
      await saveSourceTextbook(storedRecord)

      // 3. Batch-digest every page adaptively, saving progress incrementally to Supabase.
      setStatus('Preparing PDF batches…')
      const bytes = new Uint8Array(await file.arrayBuffer())
      const result = await digestPdfInBatches(storedRecord, bytes, file.name, controller.signal)

      if (result.cancelled) {
        setNotice(
          result.savedChars > 0
            ? `Cancelled. Stored "${file.name}" in Supabase with ${result.savedChars.toLocaleString()} chars saved so far.`
            : `Cancelled. "${file.name}" is stored in Supabase; use Retry digest when ready.`,
        )
      } else if (result.savedChars === 0) {
        setError(`"${file.name}" is stored in Supabase, but no usable reference text was extracted.`)
      } else if (result.failedRanges.length > 0) {
        setNotice(
          `Stored "${file.name}" (${result.totalPages} pages, ${result.savedChars.toLocaleString()} chars). ${result.failedRanges.length} batch(es) skipped: ${result.failedRanges.slice(0, 5).join(', ')}.`,
        )
      } else {
        setNotice(
          `Stored "${file.name}" in Supabase, digested all ${result.totalPages} pages (${result.savedChars.toLocaleString()} chars), and set it active.`,
        )
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not import that PDF.'
      setError(
        storedRecord
          ? `"${file.name}" is stored in Supabase, but reading failed: ${message}`
          : message,
      )
    } finally {
      abortRef.current = null
      setStatus(null)
      setProgressPct(null)
    }
  }

  async function retryDigest(book: SourceTextbook) {
    if (!book.filePath) return
    setError(null)
    setNotice(null)
    setProgressPct(null)
    setRetryingId(book.id)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      setStatus(`Fetching "${book.title}" from Supabase…`)
      const downloadUrl = await requestSignedTextbookDownload(book.filePath)
      const response = await fetch(downloadUrl, { signal: controller.signal })
      if (!response.ok) throw new Error(`Could not download stored PDF (${response.status}).`)
      const bytes = new Uint8Array(await response.arrayBuffer())
      const result = await digestPdfInBatches(book, bytes, book.fileName ?? `${book.title}.pdf`, controller.signal)

      if (result.cancelled) {
        setNotice(`Cancelled. Kept ${result.savedChars.toLocaleString()} chars saved for "${book.title}".`)
      } else if (result.savedChars === 0) {
        throw new Error('No usable reference content was found in that PDF.')
      } else {
        setNotice(
          `Digested ${result.totalPages} pages for "${book.title}" (${result.savedChars.toLocaleString()} chars)` +
          (result.failedRanges.length > 0 ? ` — ${result.failedRanges.length} batch(es) skipped.` : ' and set it active.'),
        )
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not read that stored PDF.')
      }
    } finally {
      abortRef.current = null
      setRetryingId(null)
      setStatus(null)
      setProgressPct(null)
    }
  }

  const busy = Boolean(status)

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <BookMarked size={19} />
        </span>
        <div>
          <h2 className="heading text-base">Source textbooks</h2>
          <p className="text-xs text-muted">
            Organize PDFs (up to 200 MB) by program and topic. Uploaded PDFs sit in Supabase first, are digested in adaptive page batches to cover every page, and ground 70% of flashcards, questions and notes (30% AI-generated).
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

      {/* Program & Topic organizer + Import PDF */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">Program</span>
          <select
            className="input"
            value={programFilter}
            onChange={(event) => handleProgramChange(event.target.value as ProgramId | '')}
            disabled={busy}
          >
            <option value="">All programs</option>
            {availablePrograms.map((item) => (
              <option key={item.id} value={item.id}>{item.code} — {item.shortName}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">Topic</span>
          <select
            className="input"
            value={topicFilter}
            onChange={(event) => handleTopicChange(event.target.value)}
            disabled={busy}
          >
            <option value="">All topics</option>
            {topicGroups.map(({ subject, topics }) => (
              <optgroup key={subject.id} label={subject.name}>
                {topics.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      <input
        ref={pdfInput}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(event) => void handlePdfFile(event)}
      />
      <div className="mb-4 flex gap-2">
        <button
          type="button"
          className="btn btn-primary flex-1 !text-xs"
          disabled={busy}
          onClick={() => pdfInput.current?.click()}
        >
          {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
          {status ?? 'Import PDF (up to 200 MB)'}
        </button>
        {busy && (
          <button
            type="button"
            className="btn btn-secondary !px-3 !text-xs"
            onClick={() => abortRef.current?.abort()}
          >
            <X size={14} /> Cancel
          </button>
        )}
      </div>

      {busy && progressPct !== null && (
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full bg-brand-600 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
          />
        </div>
      )}

      {filteredTextbooks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
          {sourceTextbooks.length === 0
            ? 'No source textbooks yet. Pick a program and topic above, then import a PDF.'
            : 'No source textbooks match the selected program and topic.'}
        </div>
      ) : (
        <div className="space-y-2">
          {filteredTextbooks.map((book) => {
            const isSelected = selected.has(book.id)
            const program = book.programId ? catalog.programs.find((item) => item.id === book.programId) : null
            const topic = book.topicId ? catalog.topics.find((item) => item.id === book.topicId) : null
            const subject = !topic && book.subjectId ? catalog.subjects.find((item) => item.id === book.subjectId) : null
            const hasDigest = book.referenceText.trim().length > 0
            const retrying = retryingId === book.id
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
                  {book.fileName && (
                    <p className="truncate text-[0.7rem] text-muted">{book.fileName}</p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {program && <Badge tone="brand">{program.code}</Badge>}
                    {topic && <Badge tone="neutral">{topic.name}</Badge>}
                    {subject && <Badge tone="neutral">{subject.name}</Badge>}
                    {hasDigest ? (
                      <Badge tone="neutral">{book.referenceText.length.toLocaleString()} chars</Badge>
                    ) : (
                      <Badge tone="warning">Pending digest</Badge>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!hasDigest && book.filePath && (
                    <button
                      type="button"
                      className="btn btn-ghost size-7 !px-0"
                      title="Retry reading PDF from Supabase"
                      disabled={retrying || busy}
                      onClick={() => void retryDigest(book)}
                    >
                      <RefreshCw size={13} className={cn(retrying && 'animate-spin')} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost size-7 !px-0"
                    title="Delete textbook"
                    disabled={retrying}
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
        {selectedTextbookIds.length} active reference{selectedTextbookIds.length === 1 ? '' : 's'}
        {(programFilter || topicFilter) && sourceTextbooks.length > filteredTextbooks.length
          ? ` · Showing ${filteredTextbooks.length} of ${sourceTextbooks.length} stored PDFs`
          : ''}
      </p>
    </>
  )
}
