import {
  BookMarked,
  Check,
  ChevronDown,
  LoaderCircle,
  RefreshCw,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import {
  requestSignedTextbookUpload,
  uploadTextbookPdf,
} from '../lib/gemini'
import {
  cancelTextbookDigestJob,
  startTextbookDigestJob,
  useJobs,
} from '../lib/jobs'
import { supabase } from '../lib/supabase'
import type { ProgramId, SourceTextbook, Subject, Topic } from '../lib/types'
import { friendlyStudyMessage } from '../lib/userMessages'
import { cn } from '../lib/utils'
import { Badge } from './ui'

const DIRECT_UPLOAD_LIMIT_BYTES = 2_800_000
const MAX_TEXTBOOK_FILE_BYTES = 200 * 1024 * 1024
const PAGES_PER_BATCH = 10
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

/** Lightweight count of `[p.START-END]` page markers without importing pdf-lib. */
function countCoveredPages(referenceText: string): number {
  const covered = new Set<number>()
  const pattern = /^\[p\.(\d+)(?:-(\d+))?\]/gm
  let match: RegExpExecArray | null
  while ((match = pattern.exec(referenceText)) !== null) {
    const start = Number(match[1])
    const end = match[2] ? Number(match[2]) : start
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      for (let page = start; page <= end; page += 1) covered.add(page)
    }
  }
  return covered.size
}

/** Returns all assigned topic IDs for a textbook (supporting legacy single `topicId`). */
function textbookTopicIds(book: SourceTextbook): string[] {
  if (Array.isArray(book.topicIds) && book.topicIds.length > 0) return book.topicIds
  return book.topicId ? [book.topicId] : []
}

/** Reusable multi-topic checkbox list grouped by subject. */
function MultiTopicList({
  groups,
  selectedIds,
  onToggle,
  disabled,
}: {
  groups: Array<{ subject: Subject; topics: Topic[] }>
  selectedIds: string[]
  onToggle: (topicId: string) => void
  disabled?: boolean
}) {
  const picked = new Set(selectedIds)
  if (groups.length === 0) {
    return <p className="p-3 text-xs text-muted">No topics available for this program.</p>
  }
  return (
    <div className="max-h-56 space-y-3 overflow-y-auto p-3">
      {groups.map(({ subject, topics }) => (
        <div key={subject.id}>
          <p className="mb-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-muted">
            {subject.name}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {topics.map((topic) => {
              const active = picked.has(topic.id)
              return (
                <button
                  key={topic.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggle(topic.id)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[0.7rem] font-semibold transition',
                    active
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-line bg-surface text-ink hover:border-brand-400',
                  )}
                >
                  {active && <Check size={11} strokeWidth={3} />}
                  {topic.name}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Upload raw PDF to Supabase Storage first so digestion reads the stored object. */
async function storePdfInSupabase(file: File): Promise<{ id: string; path: string }> {
  if (file.size <= DIRECT_UPLOAD_LIMIT_BYTES) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    return uploadTextbookPdf(file.name, bytesToBase64(bytes))
  }
  if (!supabase) {
    throw new Error('Large PDFs (over 2.8 MB) require a connection to save.')
  }
  const signed = await requestSignedTextbookUpload(file.name)
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .uploadToSignedUrl(signed.path, signed.token, file, {
      contentType: 'application/pdf',
    })
  if (error) {
    throw new Error(`Could not store "${file.name}". Please try again.`)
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
        ? `${count} source textbook${count === 1 ? '' : 's'} · Manage`
        : sourceTextbooks.length > 0
          ? 'Select textbooks in Settings'
          : 'Import PDF in Settings'}
    </Link>
  )
}

/** Settings section: Program & multi-Topic organizer + PDF import (stored in Supabase first, background batch-digested). */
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
  const { textbook: job } = useJobs()
  const [programFilter, setProgramFilter] = useState<ProgramId | ''>('')
  const [topicFilters, setTopicFilters] = useState<string[]>([])
  const [topicMenuOpen, setTopicMenuOpen] = useState(false)
  const [editingTopicsId, setEditingTopicsId] = useState<string | null>(null)
  const [uploadingStatus, setUploadingStatus] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)

  const selected = useMemo(() => new Set(selectedTextbookIds), [selectedTextbookIds])

  const buildTopicGroups = useMemo(
    () => (forProgram: ProgramId | '') => {
      const subjects = catalog.subjects.filter((subject) =>
        forProgram
          ? subject.programId === forProgram
          : availablePrograms.some((program) => program.id === subject.programId),
      )
      return subjects
        .map((subject) => ({
          subject,
          topics: catalog.topics.filter((topic) => topic.subjectId === subject.id),
        }))
        .filter((group) => group.topics.length > 0)
    },
    [catalog.subjects, catalog.topics, availablePrograms],
  )

  const topicGroups = useMemo(() => buildTopicGroups(programFilter), [buildTopicGroups, programFilter])

  const filteredTextbooks = useMemo(
    () =>
      sourceTextbooks.filter((book) => {
        if (programFilter && book.programId !== programFilter) return false
        if (topicFilters.length > 0) {
          const ids = textbookTopicIds(book)
          if (!ids.some((id) => topicFilters.includes(id))) return false
        }
        return true
      }),
    [sourceTextbooks, programFilter, topicFilters],
  )

  function toggleSelection(id: string) {
    const next = selected.has(id)
      ? selectedTextbookIds.filter((item) => item !== id)
      : [...selectedTextbookIds, id]
    setSelectedTextbookIds(next)
  }

  function handleProgramChange(next: ProgramId | '') {
    setProgramFilter(next)
    if (next && topicFilters.length > 0) {
      setTopicFilters((current) =>
        current.filter((id) => catalog.topics.find((item) => item.id === id)?.programId === next),
      )
    }
  }

  function toggleTopicFilter(topicId: string) {
    setTopicFilters((current) => {
      const next = current.includes(topicId)
        ? current.filter((id) => id !== topicId)
        : [...current, topicId]
      if (!programFilter && next.length > 0) {
        const programs = new Set(
          next
            .map((id) => catalog.topics.find((item) => item.id === id)?.programId)
            .filter((value): value is ProgramId => Boolean(value)),
        )
        if (programs.size === 1) setProgramFilter([...programs][0])
      }
      return next
    })
  }

  async function toggleBookTopic(book: SourceTextbook, topicId: string) {
    const current = textbookTopicIds(book)
    const next = current.includes(topicId)
      ? current.filter((id) => id !== topicId)
      : [...current, topicId]
    const subjects = new Set(
      next
        .map((id) => catalog.topics.find((item) => item.id === id)?.subjectId)
        .filter((value): value is string => Boolean(value)),
    )
    await saveSourceTextbook({
      ...book,
      subjectId: subjects.size === 1 ? [...subjects][0] : null,
      topicId: next[0] ?? null,
      topicIds: next,
    })
  }

  async function handlePdfFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadError(null)

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setUploadError('Please choose a PDF file.')
      return
    }
    if (file.size > MAX_TEXTBOOK_FILE_BYTES) {
      setUploadError('Textbook PDF is too large. Maximum size is 200 MB.')
      return
    }

    const chosenTopics = topicFilters
      .map((id) => catalog.topics.find((item) => item.id === id))
      .filter((item): item is Topic => Boolean(item))
    const uniquePrograms = new Set(chosenTopics.map((item) => item.programId))
    const uniqueSubjects = new Set(chosenTopics.map((item) => item.subjectId))
    const programId = programFilter || (uniquePrograms.size === 1 ? [...uniquePrograms][0] : null)
    const subjectId = uniqueSubjects.size === 1 ? [...uniqueSubjects][0] : null
    const topicIds = chosenTopics.map((item) => item.id)

    try {
      // 1. Store the raw PDF in Supabase Storage first.
      setUploadingStatus(`Uploading "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB)…`)
      const uploaded = await storePdfInSupabase(file)

      // 2. Save the textbook record in Supabase right away with its storage path.
      const storedRecord: SourceTextbook = {
        id: uploaded.id || `tbx-${crypto.randomUUID()}`,
        userId: user?.id ?? 'anonymous',
        title: titleFromFileName(file.name),
        author: '',
        edition: '',
        programId,
        subjectId,
        topicId: topicIds[0] ?? null,
        topicIds,
        referenceText: '',
        fileName: file.name,
        filePath: uploaded.path,
        createdAt: new Date().toISOString(),
      }
      await saveSourceTextbook(storedRecord)
      setTopicMenuOpen(false)

      // 3. Hand off to the background batch digester (keeps running if user leaves Settings).
      const bytes = new Uint8Array(await file.arrayBuffer())
      startTextbookDigestJob({
        record: storedRecord,
        bytes,
        fileName: file.name,
        pagesPerBatch: PAGES_PER_BATCH,
        resume: false,
      })
    } catch (cause) {
      setUploadError(friendlyStudyMessage(cause, 'Studdi could not add this textbook yet. Please try again.'))
    } finally {
      setUploadingStatus(null)
    }
  }

  function resumeDigest(book: SourceTextbook) {
    if (!book.filePath || job.running || uploadingStatus) return
    setUploadError(null)
    startTextbookDigestJob({
      record: book,
      fileName: book.fileName ?? `${book.title}.pdf`,
      pagesPerBatch: PAGES_PER_BATCH,
      resume: book.referenceText.trim().length > 0,
    })
  }

  function retryFailedDigest() {
    const book = sourceTextbooks.find((item) => item.id === job.bookId)
    if (!book || job.running || job.failedRanges.length === 0) return
    setUploadError(null)
    startTextbookDigestJob({
      record: book,
      fileName: book.fileName ?? `${book.title}.pdf`,
      pagesPerBatch: PAGES_PER_BATCH,
      resume: true,
    }, { retryFailed: true })
  }

  const busy = Boolean(uploadingStatus) || job.running
  const progressPct = job.totalPages > 0 ? Math.round((job.pagesDigested / job.totalPages) * 100) : null
  const activeError = uploadError ?? job.error

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <BookMarked size={19} />
        </span>
        <div>
          <h2 className="heading text-base">Source textbooks</h2>
          <p className="text-xs text-muted">
            Store textbooks in PDF file as a reference and source to your question and concept scraping
          </p>
        </div>
      </div>

      {activeError && (
        <div className="mb-3 rounded-lg border border-rose-400 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
          {activeError}
        </div>
      )}
      {!job.running && job.notice && (
        <div className="mb-3 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
          {job.notice}
        </div>
      )}
      {!job.running && job.failedRanges.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <RefreshCw size={14} />
          <span className="flex-1">
            {job.failedRanges.length} digestion batch{job.failedRanges.length === 1 ? '' : 'es'} failed. Retry the incomplete pages with smaller batches.
          </span>
          <button type="button" className="btn btn-secondary !text-xs" onClick={retryFailedDigest}>
            <RefreshCw size={13} /> Retry failed batches
          </button>
        </div>
      )}

      {/* Program & Multi-topic organizer */}
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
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

        <div className="block">
          <span className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
            <span>Topics (multiple)</span>
            {topicFilters.length > 0 && (
              <button
                type="button"
                className="font-semibold text-brand-600 hover:underline dark:text-brand-400"
                disabled={busy}
                onClick={() => setTopicFilters([])}
              >
                Clear ({topicFilters.length})
              </button>
            )}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => setTopicMenuOpen((open) => !open)}
            className="input flex items-center justify-between gap-2 text-left"
          >
            <span className="truncate">
              {topicFilters.length === 0
                ? 'All topics'
                : `${topicFilters.length} topic${topicFilters.length === 1 ? '' : 's'} selected`}
            </span>
            <ChevronDown size={15} className={cn('shrink-0 text-muted transition-transform', topicMenuOpen && 'rotate-180')} />
          </button>
        </div>
      </div>

      {topicFilters.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {topicFilters.map((id) => {
            const topic = catalog.topics.find((item) => item.id === id)
            if (!topic) return null
            return (
              <button
                key={id}
                type="button"
                disabled={busy}
                onClick={() => toggleTopicFilter(id)}
                className="inline-flex items-center gap-1 rounded-full border border-brand-500 bg-brand-50 px-2.5 py-0.5 text-[0.7rem] font-semibold text-brand-700 transition hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-300"
                title="Remove topic"
              >
                {topic.name}
                <X size={11} />
              </button>
            )
          })}
        </div>
      )}

      {topicMenuOpen && (
        <div className="mb-3 overflow-hidden rounded-xl border border-line bg-surface-2">
          <MultiTopicList
            groups={topicGroups}
            selectedIds={topicFilters}
            onToggle={toggleTopicFilter}
            disabled={busy}
          />
        </div>
      )}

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
          {uploadingStatus ?? (job.running ? job.progress || 'Digesting…' : 'Import PDF (up to 200 MB)')}
        </button>
        {job.running && (
          <button
            type="button"
            className="btn btn-secondary !px-3 !text-xs"
            onClick={cancelTextbookDigestJob}
          >
            <X size={14} /> Cancel
          </button>
        )}
      </div>

      {job.running && (
        <div className="mb-4 space-y-1.5 rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-800 dark:border-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
          <div className="flex flex-wrap items-center gap-2 font-semibold">
            <LoaderCircle size={14} className="animate-spin" />
            <span className="flex-1">{job.progress || `Digesting ${job.bookTitle}…`}</span>
            <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[0.65rem] text-white">
              {job.savedChars.toLocaleString()} chars saved
            </span>
          </div>
          {progressPct !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-brand-200/70 dark:bg-brand-900/60">
              <div
                className="h-full bg-brand-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
              />
            </div>
          )}
          <p className="text-[0.65rem] opacity-80">
            You can switch tabs or pages — batch digestion continues in the background and saves every batch.
          </p>
        </div>
      )}

      {filteredTextbooks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
          {sourceTextbooks.length === 0
            ? 'No source textbooks yet. Pick a program and one or more topics above, then import a PDF.'
            : 'No source textbooks match the selected program and topics.'}
        </div>
      ) : (
        <div
          className={cn(
            'scrollbar-thin flex gap-2',
            filteredTextbooks.length > 1
              ? 'snap-x snap-mandatory overflow-x-auto pb-1 md:snap-none md:flex-col md:overflow-x-hidden md:overflow-y-auto'
              : 'flex-col',
            filteredTextbooks.length > 5 && 'md:max-h-[30rem] md:pr-1',
          )}
        >
          {filteredTextbooks.map((book) => {
            const isSelected = selected.has(book.id)
            const program = book.programId ? catalog.programs.find((item) => item.id === book.programId) : null
            const assignedTopicIds = textbookTopicIds(book)
            const assignedTopics = assignedTopicIds
              .map((id) => catalog.topics.find((item) => item.id === id))
              .filter((item): item is Topic => Boolean(item))
            const subject = assignedTopics.length === 0 && book.subjectId
              ? catalog.subjects.find((item) => item.id === book.subjectId)
              : null
            const hasDigest = book.referenceText.trim().length > 0
            const coveredPages = hasDigest ? countCoveredPages(book.referenceText) : 0
            const isThisJob = job.running && job.bookId === book.id
            const editingTopics = editingTopicsId === book.id
            return (
              <div
                key={book.id}
                className={cn(
                  'rounded-xl border p-3 transition',
                  filteredTextbooks.length > 1 && 'w-[86vw] max-w-sm shrink-0 snap-start md:w-full md:max-w-none',
                  isSelected ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-500/10' : 'border-line bg-surface-2',
                )}
              >
                <div className="flex items-start gap-3">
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
                      {assignedTopics.map((topic) => (
                        <Badge key={topic.id} tone="neutral">{topic.name}</Badge>
                      ))}
                      {subject && <Badge tone="neutral">{subject.name}</Badge>}
                      {coveredPages > 0 && <Badge tone="success">{coveredPages} pages covered</Badge>}
                      {hasDigest ? (
                        <Badge tone="neutral">{book.referenceText.length.toLocaleString()} chars</Badge>
                      ) : (
                        <Badge tone="warning">Pending digest</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      className={cn('btn btn-ghost size-7 !px-0', editingTopics && 'text-brand-600 dark:text-brand-400')}
                      title="Assign topics covered by this textbook"
                      onClick={() => setEditingTopicsId(editingTopics ? null : book.id)}
                    >
                      <Tag size={13} />
                    </button>
                    {book.filePath && (
                      <button
                        type="button"
                        className="btn btn-ghost size-7 !px-0"
                        title={hasDigest ? 'Resume / fill missing pages from stored PDF' : 'Digest stored PDF'}
                        disabled={busy}
                        onClick={() => resumeDigest(book)}
                      >
                        <RefreshCw size={13} className={cn(isThisJob && 'animate-spin')} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost size-7 !px-0"
                      title="Delete textbook"
                      disabled={isThisJob}
                      onClick={() => void deleteSourceTextbook(book.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {editingTopics && (
                  <div className="mt-3 overflow-hidden rounded-lg border border-line bg-surface">
                    <MultiTopicList
                      groups={buildTopicGroups(book.programId ?? '')}
                      selectedIds={assignedTopicIds}
                      onToggle={(topicId) => void toggleBookTopic(book, topicId)}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <p className="mt-3 text-xs text-muted">
        {selectedTextbookIds.length} active reference{selectedTextbookIds.length === 1 ? '' : 's'}
        {(programFilter || topicFilters.length > 0) && sourceTextbooks.length > filteredTextbooks.length
          ? ` · Showing ${filteredTextbooks.length} of ${sourceTextbooks.length} stored PDFs`
          : ''}
      </p>
    </>
  )
}
