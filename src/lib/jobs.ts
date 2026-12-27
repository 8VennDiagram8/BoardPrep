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
  type QuestionSaveResult,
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
import { readLocal, removeLocal, writeLocal } from './local'
import { AGENT_BUSY_MESSAGE, friendlyStudyMessage } from './userMessages'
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
  saveNotice: string | null
}

interface PdfJob {
  running: boolean
  progress: string
  questions: Question[]
  savedCount: number
  saving: boolean
  saved: boolean
  failedRanges: string[]
  finished: boolean
  cancelled: boolean
  error: string | null
  notice: string | null
  saveNotice: string | null
}

interface FlashcardJob {
  running: boolean
  progress: string
  cards: Flashcard[]
  savedCount: number
  saving: boolean
  saved: boolean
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
  saveNotice: null,
}

const initialPdf: PdfJob = {
  running: false,
  progress: '',
  questions: [],
  savedCount: 0,
  saving: false,
  saved: false,
  failedRanges: [],
  finished: false,
  cancelled: false,
  error: null,
  notice: null,
  saveNotice: null,
}

const initialFlashcards: FlashcardJob = {
  running: false,
  progress: '',
  cards: [],
  savedCount: 0,
  saving: false,
  saved: false,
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
    const transient = /high demand|overloaded|resource exhausted|rate limit|too many requests|429|503|try again later|timed out|timeout/i.test(message)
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
  existingPrompts?: string[]
}

let generateController: AbortController | null = null

/** Store the original input so we can retry failed topics later. */
let lastGenerateInput: GenerateJobInput | null = null

export function startGenerateJob(input: GenerateJobInput): void {
  if (state.generate.running) return

  // Store the original input for potential retry of failed topics.
  lastGenerateInput = input

  const controller = new AbortController()
  generateController = controller
  patchGenerate({ running: true, progress: '', batches: [], error: null, saved: false, saveNotice: null })

  void (async () => {
    const results: GenerateBatch[] = []
    const failures: string[] = []
    const seenPrompts = new Set((input.existingPrompts ?? []).map(normalisePrompt))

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
            existingPrompts: [
              ...(input.existingPrompts ?? []),
              ...results.flatMap((batch) => batch.questions.map((question) => question.prompt)),
            ],
          }),
          controller.signal,
        )
        if (controller.signal.aborted) break
        const fresh = questions.filter((question) => {
          const key = normalisePrompt(question.prompt)
          if (!key || seenPrompts.has(key)) return false
          seenPrompts.add(key)
          return true
        })
        if (fresh.length > 0) {
          results.push({ topicId: target.id, questions: fresh })
          patchGenerate({ batches: [...results] })
        }
      } catch (cause) {
        if (controller.signal.aborted) break
        failures.push(`${target.name}: ${friendlyStudyMessage(cause, 'The study assistant could not create questions for this topic. Please try again.')}`)
      }
    }

    patchGenerate({
      running: false,
      progress: '',
      batches: results,
      error: failures.some((failure) => failure.includes(AGENT_BUSY_MESSAGE))
        ? AGENT_BUSY_MESSAGE
        : failures.length > 0
          ? `${failures.length} topic(s) could not finish. ${failures[0]}`
          : null,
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
     batches: [],
     saved: false,
   })

   try {
     // Re-run startGenerateJob with the original input. Duplicate checks prevent
     // previously saved or previewed questions from being added twice.
     // The previously failed topics get another attempt via retryOnDemand.
     await startGenerateJob(savedInput)
   } catch (cause) {
     console.warn('[Studdi] The study assistant could not retry the requested topics.')
     patchGenerate({
       error: friendlyStudyMessage(cause, 'The study assistant could not retry the requested topics. Please try again.'),
       running: false,
       progress: '',
     })
   }
 }

export async function saveGenerateJob(
  userId: string,
  persist: (questions: Question[]) => Promise<void | QuestionSaveResult> = (questions) => addQuestions(questions, userId),
): Promise<void> {
  const questions = state.generate.batches.flatMap((batch) => batch.questions)
  if (questions.length === 0) return
  patchGenerate({ saving: true })
  let result: void | QuestionSaveResult
  try {
    result = await persist(questions)
  } catch (cause) {
    patchGenerate({
      saving: false,
      error: friendlyStudyMessage(cause, 'Your questions could not be saved right now. Please try again.'),
    })
    return
  }
  const savedCount = result ? result.saved.length : questions.length
  const skippedCount = result ? result.skippedCount : 0
  patchGenerate({
    saving: false,
    saved: true,
    saveNotice: savedCount > 0
      ? `${savedCount} question${savedCount === 1 ? '' : 's'} saved to your bank.`
      : skippedCount > 0
        ? 'These questions are already in your question bank.'
        : 'Questions saved to your bank.',
    batches: [],
  })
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
let activePdfCheckpointKey: string | null = null
let activePdfFingerprint: string | null = null
let lastPdfInput: PdfJobInput | null = null
let pdfRetryAttempt = 0

interface PdfCheckpoint {
  fingerprint: string
  fileName: string
  pageCount: number
  completedPages: number[]
  questions: Question[]
}

interface SavedPdfExtraction {
  fingerprint: string
  prompts: string[]
}

function pdfCheckpointKey(userId: string, fingerprint: string): string {
  return `pdf-import-checkpoint:${userId}:${fingerprint}`
}

function savedPdfExtractionKey(userId: string, fingerprint: string): string {
  return `pdf-import-saved:${userId}:${fingerprint}`
}

async function fingerprintPdf(bytes: Uint8Array): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('')
  } catch {
    return `${bytes.byteLength}-${bytes.slice(0, 32).join('.')}-${bytes.slice(-32).join('.')}`
  }
}

function normalisePrompt(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim()
}

function pdfFailureMessage(failures: string[]): string {
  if (failures.length === 0) return 'The study assistant could not finish reading this PDF. Please try again.'
  const details = failures.join(' · ')
  return failures.length === 1
    ? `PDF extraction could not finish ${details}.`
    : `PDF extraction could not finish ${failures.length} page batches: ${details}.`
}

export function startPdfJob(input: PdfJobInput, options?: { retryFailed?: boolean }): void {
  if (state.pdf.running) return

  if (options?.retryFailed) {
    pdfRetryAttempt += 1
  } else {
    lastPdfInput = input
    pdfRetryAttempt = 0
  }

  const controller = new AbortController()
  pdfController = controller
  patchPdf({
    running: true,
    progress: 'Reading PDF…',
    questions: [],
    savedCount: 0,
    saving: false,
    saved: false,
    saveNotice: null,
    failedRanges: [],
    finished: false,
    cancelled: false,
    error: null,
    notice: null,
  })

  void (async () => {
    const failures: string[] = []

    try {
      const { buildAdaptivePdfBatch, loadPdfDocument, toBase64 } = await import('./pdf')
      const { doc, pageCount } = await loadPdfDocument(input.bytes)
      const requestedBatchSize = Math.min(10, Math.max(1, Math.floor(input.pagesPerBatch) || 10))
      const batchSize = Math.max(1, Math.floor(requestedBatchSize / (2 ** pdfRetryAttempt)))
      const fingerprint = await fingerprintPdf(input.bytes)
      activePdfFingerprint = fingerprint
      activePdfCheckpointKey = pdfCheckpointKey(input.userId, fingerprint)
      const checkpoint = readLocal<PdfCheckpoint | null>(activePdfCheckpointKey, null)
      const restored = checkpoint && checkpoint.fingerprint === fingerprint && checkpoint.pageCount === pageCount
        ? checkpoint
        : null
      // An earlier run may have marked every page complete after Gemini returned
      // only duplicates. Reprocess that empty checkpoint so the current run can
      // recognize the saved questions instead of reporting an empty PDF.
      const emptyCompletedCheckpoint = Boolean(
        restored &&
        restored.questions.length === 0 &&
        restored.completedPages.length >= pageCount,
      )
      const usableRestored = emptyCompletedCheckpoint ? null : restored
      if (emptyCompletedCheckpoint) removeLocal(activePdfCheckpointKey)
      const savedExtraction = readLocal<SavedPdfExtraction | null>(savedPdfExtractionKey(input.userId, fingerprint), null)
      // This marker is written only after the user successfully saves the
      // extracted questions. Do not depend on the catalog being finished
      // loading after a refresh; that used to cause one duplicate preview.
      const allSavedQuestionsStillExist = Boolean(
        savedExtraction &&
        savedExtraction.fingerprint === fingerprint &&
        savedExtraction.prompts.length > 0 &&
        savedExtraction.prompts.every((prompt) => typeof prompt === 'string' && prompt.length > 0),
      )
      if (allSavedQuestionsStillExist) {
        patchPdf({
          finished: true,
          notice: 'all questions are already extracted and saved in your question bank questionnaire',
          error: null,
          failedRanges: [],
          questions: [],
          savedCount: 0,
        })
        return
      }
      const savedPromptKeys = new Set(input.existingPrompts.map(normalisePrompt))
      const collected: Question[] = usableRestored?.questions ?? []
      const completedPages = new Set(usableRestored?.completedPages ?? [])
      const seen = new Set([
        ...input.existingPrompts.map(normalisePrompt),
        ...collected.map((question) => normalisePrompt(question.prompt)),
      ])
      let extractedQuestionCount = 0
      let duplicateSavedQuestionCount = 0
      patchPdf({
        questions: [...collected],
        savedCount: collected.length,
        progress: usableRestored && completedPages.size > 0
          ? `Resuming after page ${Math.max(...completedPages) + 1}…`
          : 'Reading PDF…',
      })

      const persistCheckpoint = () => {
        writeLocal(activePdfCheckpointKey!, {
          fingerprint,
          fileName: input.fileName,
          pageCount,
          completedPages: [...completedPages].sort((a, b) => a - b),
          questions: collected,
        } satisfies PdfCheckpoint)
      }

      let index = 0
      while (index < pageCount) {
        if (controller.signal.aborted) break
        if (completedPages.has(index + 1)) {
          index += 1
          continue
        }
        const nextCompletedPage = [...completedPages]
          .filter((page) => page > index + 1)
          .sort((a, b) => a - b)[0]
        const endLimit = nextCompletedPage ? nextCompletedPage - 1 : pageCount
        const batch = await buildAdaptivePdfBatch(
          doc,
          index,
          endLimit,
          batchSize,
          DIGEST_MAX_CHUNK_BYTES,
        )
        const start = batch.startPage
        const end = batch.endPage
        patchPdf({ progress: `Pages ${start}–${end} of ${pageCount} · ${collected.length} ready so far` })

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
              existingPrompts: [
                ...input.existingPrompts,
                ...collected.map((question) => question.prompt),
              ],
            }, controller.signal),
            controller.signal,
          )
          if (controller.signal.aborted) break

          const fresh: Question[] = []
          for (const question of found) {
            const key = normalisePrompt(question.prompt)
            if (!key) continue
            extractedQuestionCount += 1
            if (savedPromptKeys.has(key)) duplicateSavedQuestionCount += 1
            if (seen.has(key)) continue
            seen.add(key)
            fresh.push(question)
            collected.push(question)
          }
          if (fresh.length > 0) {
            patchPdf({ savedCount: collected.length, questions: [...collected] })
          }
          for (let page = batch.startPage; page <= batch.endPage; page += 1) completedPages.add(page)
          persistCheckpoint()
        } catch (cause) {
          if (controller.signal.aborted) break
          failures.push(`pages ${start}–${end}: ${friendlyStudyMessage(cause, 'The study assistant could not read this page batch. Please retry the failed batches.')}`)
        }
        index = batch.nextIndex
      }

      if (!controller.signal.aborted) {
        const allQuestionsAlreadySaved =
          failures.length === 0 &&
          collected.length === 0 &&
          extractedQuestionCount > 0 &&
          duplicateSavedQuestionCount === extractedQuestionCount
        patchPdf({
          finished: true,
          notice: allQuestionsAlreadySaved
            ? 'all questions are already extracted and saved in your question bank questionnaire'
            : null,
          failedRanges: failures,
          error:
            allQuestionsAlreadySaved
              ? null
              : failures.length > 0
                  ? pdfFailureMessage(failures)
                  : collected.length === 0
                    ? 'No questions were found in this PDF.'
                    : null,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchPdf({
          error: friendlyStudyMessage(cause, 'The study assistant could not finish reading this PDF. Please try again.'),
          failedRanges: failures,
        })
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

export async function savePdfJob(
  userId: string,
  persist: (questions: Question[]) => Promise<void | QuestionSaveResult> = (questions) => addQuestions(questions, userId),
): Promise<void> {
  const questions = state.pdf.questions
  if (questions.length === 0) return
  patchPdf({ saving: true })
  let result: void | QuestionSaveResult
  try {
    result = await persist(questions)
  } catch (cause) {
    patchPdf({
      saving: false,
      error: friendlyStudyMessage(cause, 'Your questions could not be saved right now. Please try again.'),
    })
    return
  }
  const savedPrompts = questions.map((question) => normalisePrompt(question.prompt)).filter(Boolean)

  // Retry uses the original input object. Keep the newly saved prompts in that
  // input so a retry cannot preview the same questions again, even if the
  // catalog has not refreshed yet.
  if (lastPdfInput && savedPrompts.length > 0) {
    const knownPrompts = new Set(lastPdfInput.existingPrompts.map(normalisePrompt))
    lastPdfInput = {
      ...lastPdfInput,
      existingPrompts: [
        ...lastPdfInput.existingPrompts,
        ...savedPrompts.filter((prompt) => !knownPrompts.has(prompt)),
      ],
    }
  }

  const hasFailedRanges = state.pdf.failedRanges.length > 0
  if (activePdfFingerprint && !hasFailedRanges) {
    writeLocal(savedPdfExtractionKey(userId, activePdfFingerprint), {
      fingerprint: activePdfFingerprint,
      prompts: savedPrompts,
    } satisfies SavedPdfExtraction)
  }

  if (activePdfCheckpointKey && hasFailedRanges) {
    // Keep the completed-page map so Retry can resume only failed ranges, but
    // remove questions that have already been explicitly saved from the
    // checkpoint. Otherwise Retry restores them into the review preview.
    const checkpoint = readLocal<PdfCheckpoint | null>(activePdfCheckpointKey, null)
    if (checkpoint) writeLocal(activePdfCheckpointKey, { ...checkpoint, questions: [] })
  } else if (activePdfCheckpointKey) {
    removeLocal(activePdfCheckpointKey)
  }
  const savedCount = result ? result.saved.length : questions.length
  const skippedCount = result ? result.skippedCount : 0
  patchPdf({
    saving: false,
    saved: true,
    saveNotice: savedCount > 0
      ? `${savedCount} question${savedCount === 1 ? '' : 's'} saved to your bank.`
      : skippedCount > 0
        ? 'These questions are already in your question bank.'
        : 'Questions saved to your bank.',
    questions: [],
  })
}

export function resetPdfJob(): void {
  pdfController?.abort()
  if (activePdfCheckpointKey) removeLocal(activePdfCheckpointKey)
  activePdfCheckpointKey = null
  activePdfFingerprint = null
  lastPdfInput = null
  pdfRetryAttempt = 0
  patchPdf({ ...initialPdf })
}

/** Retries only the PDF pages missing from the durable checkpoint. */
export function retryFailedPdfJob(): void {
  if (!lastPdfInput || state.pdf.running || state.pdf.failedRanges.length === 0) return
  startPdfJob(lastPdfInput, { retryFailed: true })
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
}

let flashcardController: AbortController | null = null

function normaliseFront(value: string): string {
  return normalisePrompt(value)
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
    saving: false,
    saved: false,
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
              [...seen],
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
            patchFlashcards({ cards: [...collected], savedCount: collected.length })
          }
        } catch (cause) {
          if (controller.signal.aborted) break
          failures.push(`${target.name}: ${friendlyStudyMessage(cause, 'The study assistant could not create flashcards for this topic. Please try again.')}`)
        }
      }

      if (!controller.signal.aborted) {
        patchFlashcards({
          finished: true,
          error: failures.some((failure) => failure.includes(AGENT_BUSY_MESSAGE))
            ? AGENT_BUSY_MESSAGE
            : failures.length > 0
              ? `${failures.length} topic(s) could not finish. ${failures[0]}`
              : null,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchFlashcards({ error: friendlyStudyMessage(cause, 'The study assistant could not create flashcards. Please try again.') })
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

export async function saveFlashcardJob(
  userId: string,
  persist: (cards: Flashcard[]) => Promise<void> = (cards) => addFlashcards(cards, userId),
): Promise<void> {
  const cards = state.flashcards.cards
  if (cards.length === 0) return
  patchFlashcards({ saving: true, error: null })
  try {
    await persist(cards)
  } catch (cause) {
    patchFlashcards({
      saving: false,
      error: friendlyStudyMessage(cause, 'Your flashcards could not be saved right now. Please try again.'),
    })
    return
  }
  patchFlashcards({ saving: false, saved: true, cards: [] })
}

export function resetFlashcardJob(): void {
  flashcardController?.abort()
  patchFlashcards({ ...initialFlashcards })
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
let textbookRetryAttempt = 0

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
export function startTextbookDigestJob(input: TextbookDigestJobInput, options?: { retryFailed?: boolean }): void {
  if (state.textbook.running) return

  if (options?.retryFailed) {
    textbookRetryAttempt += 1
  } else {
    textbookRetryAttempt = 0
  }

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
    let agentBusy = false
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
            const friendlyMessage = friendlyStudyMessage(
              cause,
              'The study assistant could not digest this page batch. Please retry the failed batches.',
            )
            if (friendlyMessage === AGENT_BUSY_MESSAGE) agentBusy = true
            console.warn(`[Studdi] Textbook study material needs another pass for pages ${label}.`)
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
      const requestedBatchSize = Math.min(10, Math.max(1, Math.floor(input.pagesPerBatch) || 10))
      const firstPassBatch = Math.max(1, Math.floor(requestedBatchSize / (2 ** textbookRetryAttempt)))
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
          error: agentBusy
            ? AGENT_BUSY_MESSAGE
            : `"${input.record.title}" is stored in Supabase, but no usable reference text was extracted.`,
        })
      } else {
        patchTextbook({
          finished: true,
          pagesDigested: covered.size,
          totalPages: pageCount,
          savedChars,
          failedRanges: finalFailedRanges,
          notice: finalFailedRanges.length > 0
            ? agentBusy
              ? AGENT_BUSY_MESSAGE
              : `Covered ${covered.size} of ${pageCount} pages (${savedChars.toLocaleString()} chars). ${finalFailedRanges.length} range(s) skipped: ${finalFailedRanges.slice(0, 5).join(', ')}.`
            : `All ${pageCount} pages digested for "${input.record.title}" (${savedChars.toLocaleString()} chars) and set active.`,
        })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        patchTextbook({
          error: friendlyStudyMessage(cause, 'The study assistant could not digest this textbook. Please retry the failed batches.'),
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
