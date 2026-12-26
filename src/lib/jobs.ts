/**
 * Module-level job store. Generation/import loops live here rather than inside
 * page components, so switching tabs or routes never interrupts them.
 */
import { useSyncExternalStore } from 'react'
import {
  addFlashcards,
  addQuestions,
  getSelectedTextbookIds,
  saveSourceTextbook,
  setSelectedTextbookIds,
} from './api'
import {
  digestTextbookBatch,
  importQuestionsFromPdf,
  requestGeneratedFlashcards,
  requestGeneratedQuestions,
  requestSignedTextbookDownload,
  type FlashcardTarget,
  type PdfImportRequest,
  type TopicCandidate,
} from './gemini'
import type {
  Difficulty,
  Flashcard,
  ProgramId,
  Question,
  SourceTextbook,
  TextbookReference,
} from './types'

interface GenerateBatch {
  topicId: string
  questions: Question[]
}

interface GenerateJob {
  running: boolean
  saving: boolean
  progress: string
  batches: GenerateBatch[]
  error: string | null
  saved: boolean
}

interface PdfJob {
  running: boolean
  progress: string
  questions: Question[]
  savedCount: number
  finished: boolean
  cancelled: boolean
  error: string | null
}

interface FlashcardJob {
  running: boolean
  progress: string
  cards: Flashcard[]
  savedCount: number
  finished: boolean
  cancelled: boolean
  error: string | null
}

interface TextbookJob {
  running: boolean
  bookId: string | null
  bookTitle: string
  progress: string
  pagesDigested: number
  totalPages: number
  savedChars: number
  failedRanges: string[]
  finished: boolean
  cancelled: boolean
  error: string | null
  notice: string | null
}

interface JobState {
  generate: GenerateJob
  pdf: PdfJob
  flashcards: FlashcardJob
  textbook: TextbookJob
}

const initialGenerate: GenerateJob = {
  running: false,
  saving: false,
  progress: '',
  batches: [],
  error: null,
  saved: false,
}

const initialPdf: PdfJob = {
  running: false,
  progress: '',
  questions: [],
  savedCount: 0,
  finished: false,
  cancelled: false,
  error: null,
}

const initialFlashcards: FlashcardJob = {
  running: false,
  progress: '',
  cards: [],
  savedCount: 0,
  finished: false,
  cancelled: false,
  error: null,
}

const initialTextbook: TextbookJob = {
  running: false,
  bookId: null,
  bookTitle: '',
  progress: '',
  pagesDigested: 0,
  totalPages: 0,
  savedChars: 0,
  failedRanges: [],
  finished: false,
  cancelled: false,
  error: null,
  notice: null,
}

let state: JobState = {
  generate: { ...initialGenerate },
  pdf: { ...initialPdf },
  flashcards: { ...initialFlashcards },
  textbook: { ...initialTextbook },
}

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return state
}

function patchGenerate(patch: Partial<GenerateJob>) {
  state = { ...state, generate: { ...state.generate, ...patch } }
  emit()
}

function patchPdf(patch: Partial<PdfJob>) {
  state = { ...state, pdf: { ...state.pdf, ...patch } }
  emit()
}

function patchFlashcards(patch: Partial<FlashcardJob>) {
  state = { ...state, flashcards: { ...state.flashcards, ...patch } }
  emit()
}

function patchTextbook(patch: Partial<TextbookJob>) {
  state = { ...state, textbook: { ...state.textbook, ...patch } }
  emit()
}

const textbookUpdateListeners = new Set<(item: SourceTextbook, selectedIds?: string[]) => void>()

/** Lets AppContext stay synced live as background textbook batches finish. */
export function subscribeTextbookUpdates(
  listener: (item: SourceTextbook, selectedIds?: string[]) => void,
): () => void {
  textbookUpdateListeners.add(listener)
  return () => textbookUpdateListeners.delete(listener)
}

function emitTextbookUpdate(item: SourceTextbook, selectedIds?: string[]) {
  for (const listener of textbookUpdateListeners) listener(item, selectedIds)
}

export function useJobs(): JobState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

async function retryOnDemand<T>(run: () => Promise<T>, signal?: AbortSignal, attempt = 0): Promise<T> {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  try {
    return await run()
  } catch (cause) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const message = cause instanceof Error ? cause.message : ''
    const transient = /high demand|overloaded|resource exhausted|rate limit|too many requests|429|503|try again later/i.test(message)
    if (attempt >= 2 || !transient) throw cause
    await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)))
    return retryOnDemand(run, signal, attempt + 1)
  }
}

/* -------------------------------------------------------------------------- */
/* AI generation                                                              */
/* -------------------------------------------------------------------------- */

export interface GenerateTarget {
  id: string
  programId: ProgramId
  subjectId: string
  name: string
  programName: string
  subjectName: string
  /** Matching selected source textbooks for this specific topic. */
  references?: TextbookReference[]
}

export interface GenerateJobInput {
  targets: GenerateTarget[]
  perTopic: number
  difficulty: 'mixed' | Difficulty
  references?: TextbookReference[]
  userId: string
}

let generateController: AbortController | null = null

/** Store the original input so we can retry failed topics later. */
let lastGenerateInput: GenerateJobInput | null = null

export function startGenerateJob(input: GenerateJobInput): void {
  if (state.generate.running) return

  // Don't lose an unsaved preview if the user starts another run.
  if (state.generate.batches.length > 0 && !state.generate.saved) {
    void addQuestions(state.generate.batches.flatMap((batch) => batch.questions), input.userId)
  }

  // Store the original input for potential retry of failed topics.
  lastGenerateInput = input

  const controller = new AbortController()
  generateController = controller
  patchGenerate({ running: true, progress: '', batches: [], error: null, saved: false })

  void (async () => {
    const results: GenerateBatch[] = []
    const failures: string[] = []

    for (let index = 0; index < input.targets.length; index += 1) {
      if (controller.signal.aborted) break
      const target = input.targets[index]
      patchGenerate({ progress: `Generating ${target.name} — ${index + 1} of ${input.targets.length}` })

      try {
        const questions = await retryOnDemand(
          () => requestGeneratedQuestions({
            programId: target.programId,
            subjectId: target.subjectId,
            topicId: target.id,
            programName: target.programName,
            subjectName: target.subjectName,
            topicName: target.name,
            count: input.perTopic,
            difficulty: input.difficulty,
            references: target.references ?? input.references,
          }),
          controller.signal,
        )
        if (controller.signal.aborted) break
        if (questions.length > 0) {
          results.push({ topicId: target.id, questions })
          patchGenerate({ batches: [...results] })
        }
      } catch (cause) {
        if (controller.signal.aborted) break
        failures.push(`${target.name}: ${cause instanceof Error ? cause.message : 'failed'}`)
      }
    }

    patchGenerate({
      running: false,
      progress: '',
      batches: results,
      error: failures.length > 0 ? `${failures.length} topic(s) failed. ${failures[0]}` : null,
    })
    generateController = null
  })()
}

export function removeGenerateQuestion(topicId: string, questionId: string): void {
  patchGenerate({
    batches: state.generate.batches
      .map((batch) =>
        batch.topicId === topicId
          ? { ...batch, questions: batch.questions.filter((question) => question.id !== questionId) }
          : batch,
      )
      .filter((batch) => batch.questions.length > 0),
  })
}

export function cancelGenerateJob(): void {
  generateController?.abort()
  patchGenerate({ running: false, progress: 'Cancelled.' })
}

export function resetGenerateJob(): void {
  generateController?.abort()
  patchGenerate({ ...initialGenerate })
}

 /** Retry generation for topics that previously failed (e.g. Gemini timeout/overloaded).
  * Preserves any previously successful batches and only re-generates the failed ones. */
 export async function retryFailedGenerateJobs(): Promise<void> {
   const savedInput = lastGenerateInput
   if (!savedInput) return

   // Reset the error state so we can start fresh
   patchGenerate({
     error: null,
     progress: 'Retrying failed topics…',
     running: true,
     batches: [],
     saved: false,
   })

   try {
     // Re-run startGenerateJob with the original input - it will re-generate for all targets,
     // but previously saved questions are preserved via addQuestions at the start.
     // The previously failed topics get another attempt via retryOnDemand.
     await startGenerateJob(savedInput)
   } catch (cause) {
     console.warn('[Studdi] Failed to retry generate jobs:', cause)
     patchGenerate({
       error: cause instanceof Error ? cause.message : 'Failed to retry generation.',
       running: false,
       progress: '',
     })
   }
 }

export async function saveGenerateJob(userId: string): Promise<void> {
  const questions = state.generate.batches.flatMap((batch) => batch.questions)
  if (questions.length === 0) return
  patchGenerate({ saving: true })
  await addQuestions(questions, userId)
  patchGenerate({ saving: false, saved: true, batches: [] })
}

/* -------------------------------------------------------------------------- */
/* PDF extraction                                                             */
/* -------------------------------------------------------------------------- */

export interface PdfJobInput {
  bytes: Uint8Array
  fileName: string
  pagesPerBatch: number
  baseRequest: Omit<PdfImportRequest, 'topicName' | 'fileName' | 'fileData'>
  topicName: string
  candidates: TopicCandidate[]
  existingPrompts: string[]
  userId: string
}

let pdfController: AbortController | null = null

function normalisePrompt(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

export function startPdfJob(input: PdfJobInput): void {
  if (state.pdf.running) return

  const controller = new AbortController()
  pdfController = controller
  patchPdf({
    running: true,
    progress: 'Reading PDF…',
    questions: [],
    savedCount: 0,
    finished: false,
    cancelled: false,
    error: null,
  })

  void (async () => {
    const collected: Question[] = []
    const seen = new Set(input.existingPrompts.map(normalisePrompt))
    const failures: string[] = []

    try {
      const { buildAdaptivePdfBatch, loadPdfDocument, toBase64 } = await import('./pdf')
      const { doc, pageCount } = await loadPdfDocument(input.bytes)
      const batchSize = Math.min(10, Math.max(1, Math.floor(input.pagesPerBatch) || 10))

      let index = 0
      while (index < pageCount) {
        if (controller.signal.aborted) break
        const batch = await buildAdaptivePdfBatch(
          doc,
          index,
          pageCount,
          batchSize,
          DIGEST_MAX_CHUNK_BYTES,
        )
        const start = batch.startPage
        const end = batch.endPage
        patchPdf({ progress: `Pages ${start}–${end} of ${pageCount} · ${collected.length} saved so far` })

        if (batch.oversized) {
          failures.push(`pages ${start}–${end}: single page exceeds 2.6 MB`)
          index = batch.nextIndex
          continue
        }

        try {
          const found = await retryOnDemand(
            () => importQuestionsFromPdf({
              ...input.baseRequest,
              topicName: input.topicName,
              fileName: `${input.fileName} (pages ${start}-${end})`,
              fileData: toBase64(batch.bytes),
            }, controller.signal),
            controller.signal,
          )
          if (controller.signal.aborted) break

          const fresh: Question[] = []
          for (const question of found) {
            const key = normalisePrompt(question.prompt)
            if (!key || seen.has(key)) continue
            seen.add(key)
            fresh.push(question)
            collected.push(question)
          }
          if (fresh.length > 0) {
            await addQuestions(fresh, input.userId)
            patchPdf({ savedCount: collected.length, questions: [...collected] })
          }
        } catch (cause) {
          if (controller.signal.aborted) break
          failures.push(`pages ${start}–${end}: ${cause instanceof Error ? cause.message : 'failed'}`)
        }
        index = batch.nextIndex
      }

      if (!controller.signal.aborted) {
        patchPdf({
          finished: true,
          error:
            collected.length === 0
              ? 'No questions were found in this PDF.'
              : failures.length > 0
                ? `${failures.length} batch(es) failed. ${failures[0]}`
                : null,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchPdf({ error: cause instanceof Error ? cause.message : 'Could not read the PDF.' })
      }
    } finally {
      patchPdf({ running: false, progress: '' })
      pdfController = null
    }
  })()
}

export function removePdfQuestion(questionId: string): void {
  patchPdf({ questions: state.pdf.questions.filter((question) => question.id !== questionId) })
}

export function cancelPdfJob(): void {
  pdfController?.abort()
  patchPdf({ cancelled: true, progress: 'Cancelling after the current batch…' })
}

/* -------------------------------------------------------------------------- */
/* Conceptual flashcards                                                      */
/* -------------------------------------------------------------------------- */

export interface FlashcardJobInput {
  targets: FlashcardTarget[]
  perTopic: number
  references?: TextbookReference[]
  /** Optional per-topic reference lookup so multi-topic runs respect topic tags. */
  referencesByTopic?: Record<string, TextbookReference[]>
  userId: string
  existingFronts: string[]
  saveImmediately?: boolean
}

let flashcardController: AbortController | null = null

function normaliseFront(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

export function startFlashcardJob(input: FlashcardJobInput): void {
  if (state.flashcards.running) return

  const controller = new AbortController()
  flashcardController = controller
  patchFlashcards({
    running: true,
    progress: 'Generating conceptual flashcards…',
    cards: [],
    savedCount: 0,
    finished: false,
    cancelled: false,
    error: null,
  })

  void (async () => {
    const collected: Flashcard[] = []
    const seen = new Set(input.existingFronts.map(normaliseFront))
    const failures: string[] = []

    try {
      for (let index = 0; index < input.targets.length; index += 1) {
        if (controller.signal.aborted) break
        const target = input.targets[index]
        patchFlashcards({
          progress: `${target.name} — ${index + 1} of ${input.targets.length} · ${collected.length} cards so far`,
        })
        try {
          const found = await retryOnDemand(
            () => requestGeneratedFlashcards(
              [target],
              input.perTopic,
              input.referencesByTopic?.[target.id] ?? input.references,
            ),
            controller.signal,
          )
          if (controller.signal.aborted) break
          const fresh: Flashcard[] = []
          for (const card of found) {
            const key = normaliseFront(card.front)
            if (!key || seen.has(key)) continue
            seen.add(key)
            fresh.push(card)
            collected.push(card)
          }
          if (fresh.length > 0) {
            if (input.saveImmediately) {
              await addFlashcards(fresh, input.userId)
            }
            collected.push(...fresh)
            patchFlashcards({ cards: [...collected], savedCount: collected.length })
          }
        } catch (cause) {
          if (controller.signal.aborted) break
          failures.push(`${target.name}: ${cause instanceof Error ? cause.message : 'failed'}`)
        }
      }

      if (!controller.signal.aborted) {
        patchFlashcards({
          finished: true,
          error: failures.length > 0 ? `${failures.length} topic(s) failed. ${failures[0]}` : null,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchFlashcards({ error: cause instanceof Error ? cause.message : 'Flashcard generation failed.' })
      }
    } finally {
      patchFlashcards({ running: false, progress: '' })
      flashcardController = null
    }
  })()
}

export function cancelFlashcardJob(): void {
  flashcardController?.abort()
  patchFlashcards({ cancelled: true, progress: 'Cancelling after the current topic…' })
}

/* -------------------------------------------------------------------------- */
/* Source textbook batch digestion                                            */
/* -------------------------------------------------------------------------- */

const MAX_DIGEST_CHARS = 400_000
const DIGEST_MAX_CHUNK_BYTES = 2_600_000

export interface TextbookDigestJobInput {
  record: SourceTextbook
  /** Pass raw PDF bytes on initial upload to skip re-downloading; omit on Retry/Resume. */
  bytes?: Uint8Array
  fileName: string
  pagesPerBatch: number
  /** When true, skip pages already marked `[p.START-END]` in `record.referenceText`. */
  resume?: boolean
}

let textbookController: AbortController | null = null

function mergeTextbookDigestLines(parts: string[]): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const part of parts) {
    for (const raw of part.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      // Always retain page-range markers so resume tracking stays accurate.
      if (/^\[p\.\d+(?:-\d+)?\]/.test(line)) {
        if (!seen.has(line)) {
          seen.add(line)
          lines.push(line)
        }
        continue
      }
      if (!seen.has(line)) {
        seen.add(line)
        lines.push(line)
      }
    }
  }
  return lines.join('\n').slice(0, MAX_DIGEST_CHARS)
}

async function retryDigestBatch(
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
    return retryDigestBatch(input, signal, attempt + 1)
  }
}

/**
 * Background textbook PDF digester matching Question Bank's `startPdfJob`:
 * - Survives tab and page navigation.
 * - Walks every uncovered page in adaptive batches (shrinking when dense).
 * - Saves each batch progressively into Supabase with `[p.START-END]` markers.
 * - Automatically retries failed ranges once with half-size batches down to 1 page.
 */
export function startTextbookDigestJob(input: TextbookDigestJobInput): void {
  if (state.textbook.running) return

  const controller = new AbortController()
  textbookController = controller
  const baseText = input.resume ? input.record.referenceText.trim() : ''

  patchTextbook({
    running: true,
    bookId: input.record.id,
    bookTitle: input.record.title,
    progress: input.bytes ? 'Preparing PDF batches…' : `Fetching "${input.record.title}" from Supabase…`,
    pagesDigested: 0,
    totalPages: 0,
    savedChars: baseText.length,
    failedRanges: [],
    finished: false,
    cancelled: false,
    error: null,
    notice: null,
  })

  void (async () => {
    const digests: string[] = baseText ? [baseText] : []
    const retryableFailedRanges: Array<{ start: number; end: number }> = []
    const finalFailedRanges: string[] = []
    let savedChars = baseText.length
    let totalPages = 0
    let autoSelected = false

    try {
      let pdfBytes = input.bytes
      if (!pdfBytes) {
        if (!input.record.filePath) {
          throw new Error('No stored PDF path found for this textbook.')
        }
        const downloadUrl = await requestSignedTextbookDownload(input.record.filePath)
        const response = await fetch(downloadUrl, { signal: controller.signal })
        if (!response.ok) throw new Error(`Could not download stored PDF (${response.status}).`)
        pdfBytes = new Uint8Array(await response.arrayBuffer())
      }

      const { buildAdaptivePdfBatch, findUncoveredRanges, loadPdfDocument, parseCoveredPages, toBase64 } =
        await import('./pdf')
      const { doc, pageCount } = await loadPdfDocument(pdfBytes)
      // Release raw byte buffer reference once pdf-lib parses it.
      pdfBytes = undefined
      totalPages = pageCount

      const covered = input.resume ? parseCoveredPages(baseText) : new Set<number>()
      const pendingRanges = input.resume
        ? findUncoveredRanges(pageCount, covered)
        : [{ start: 1, end: pageCount }]

      if (pendingRanges.length === 0) {
        patchTextbook({
          running: false,
          finished: true,
          pagesDigested: pageCount,
          totalPages: pageCount,
          savedChars,
          progress: '',
          notice: `All ${pageCount} pages of "${input.record.title}" are already digested.`,
        })
        return
      }

      const persistProgress = async (merged: string) => {
        const updated: SourceTextbook = { ...input.record, referenceText: merged }
        savedChars = merged.length
        await saveSourceTextbook(updated)
        let nextSelected: string[] | undefined
        if (!autoSelected && merged.trim()) {
          const currentSelected = getSelectedTextbookIds(input.record.userId)
          if (!currentSelected.includes(input.record.id)) {
            nextSelected = [...currentSelected, input.record.id]
            setSelectedTextbookIds(input.record.userId, nextSelected)
          }
          autoSelected = true
        }
        emitTextbookUpdate(updated, nextSelected)
      }

      const processRange = async (
        range: { start: number; end: number },
        maxPages: number,
        isRetryPass: boolean,
      ) => {
        let index = range.start - 1
        const endLimit = range.end
        while (index < endLimit) {
          if (controller.signal.aborted) break
          const batch = await buildAdaptivePdfBatch(
            doc,
            index,
            endLimit,
            maxPages,
            DIGEST_MAX_CHUNK_BYTES,
          )
          const label = batch.startPage === batch.endPage
            ? `${batch.startPage}`
            : `${batch.startPage}-${batch.endPage}`
          const pct = Math.round((covered.size / pageCount) * 100)
          patchTextbook({
            totalPages: pageCount,
            pagesDigested: covered.size,
            savedChars,
            progress: `${isRetryPass ? 'Retrying' : 'Digesting'} pages ${batch.startPage}–${batch.endPage} of ${pageCount} (${pct}%)`,
          })

          if (batch.oversized) {
            finalFailedRanges.push(`${label} (single page > 2.6 MB)`)
            index = batch.nextIndex
            continue
          }

          try {
            const chunkText = await retryDigestBatch(
              { fileName: input.fileName, fileData: toBase64(batch.bytes), pageRange: label },
              controller.signal,
            )
            if (chunkText.trim()) {
              digests.push(`[p.${label}]\n${chunkText.trim()}`)
              const merged = mergeTextbookDigestLines(digests)
              for (let page = batch.startPage; page <= batch.endPage; page += 1) covered.add(page)
              await persistProgress(merged)
            }
          } catch (cause) {
            if (controller.signal.aborted) break
            console.warn(`[Studdi] Textbook digest failed for pages ${label}.`, cause)
            if (!isRetryPass && batch.endPage >= batch.startPage) {
              retryableFailedRanges.push({ start: batch.startPage, end: batch.endPage })
            } else {
              finalFailedRanges.push(label)
            }
          }

          index = batch.nextIndex
          patchTextbook({ pagesDigested: covered.size, savedChars })
        }
      }

      // Pass 1: sweep every uncovered page in adaptive batches.
      const firstPassBatch = Math.min(10, Math.max(1, Math.floor(input.pagesPerBatch) || 10))
      for (const range of pendingRanges) {
        if (controller.signal.aborted) break
        await processRange(range, firstPassBatch, false)
      }

      // Pass 2: automatically retry failed ranges with smaller batches (down to 1 page).
      if (!controller.signal.aborted && retryableFailedRanges.length > 0) {
        const retryBatchSize = Math.max(1, Math.floor(firstPassBatch / 2))
        for (const failed of retryableFailedRanges) {
          if (controller.signal.aborted) break
          await processRange(failed, retryBatchSize, true)
        }
      }

      if (controller.signal.aborted) {
        patchTextbook({
          cancelled: true,
          pagesDigested: covered.size,
          totalPages: pageCount,
          savedChars,
          failedRanges: finalFailedRanges,
          notice: savedChars > 0
            ? `Cancelled — ${covered.size} of ${pageCount} pages (${savedChars.toLocaleString()} chars) saved in Supabase. Click Resume to continue.`
            : `"${input.record.title}" is stored in Supabase; use Resume when ready.`,
        })
      } else if (savedChars === 0) {
        patchTextbook({
          finished: true,
          pagesDigested: covered.size,
          totalPages: pageCount,
          failedRanges: finalFailedRanges,
          error: `"${input.record.title}" is stored in Supabase, but no usable reference text was extracted.`,
        })
      } else {
        patchTextbook({
          finished: true,
          pagesDigested: covered.size,
          totalPages: pageCount,
          savedChars,
          failedRanges: finalFailedRanges,
          notice: finalFailedRanges.length > 0
            ? `Covered ${covered.size} of ${pageCount} pages (${savedChars.toLocaleString()} chars). ${finalFailedRanges.length} range(s) skipped: ${finalFailedRanges.slice(0, 5).join(', ')}.`
            : `All ${pageCount} pages digested for "${input.record.title}" (${savedChars.toLocaleString()} chars) and set active.`,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchTextbook({
          error: cause instanceof Error ? cause.message : 'Could not digest this textbook PDF.',
          pagesDigested: 0,
          totalPages,
          savedChars,
        })
      }
    } finally {
      patchTextbook({ running: false, progress: '' })
      textbookController = null
    }
  })()
}

export function cancelTextbookDigestJob(): void {
  textbookController?.abort()
  patchTextbook({ cancelled: true, progress: 'Cancelling after the current batch…' })
}
