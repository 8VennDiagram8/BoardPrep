import { seedCatalog } from '../data/seed'
import { DEFAULT_SETTINGS, type StudySettings } from './types'
import { createId, readLocal, removeLocal, writeLocal } from './local'
import { supabase } from './supabase'
import type {
  Attempt,
  CalendarEvent,
  Catalog,
  ExamDate,
  FeedbackItem,
  FeedbackStatus,
  Flashcard,
  Program,
  ProgramId,
  Question,
  SourceTextbook,
  StudyNote,
  StudySession,
  WeeklyStudyTargets,
  StudyTask,
  Subject,
  Topic,
} from './types'

type DbRow = Record<string, any>

const SUPABASE_PAGE_SIZE = 1000

/**
 * PostgREST caps a single select at 1000 rows by default. Page through ordered
 * results so large question banks and flashcard decks load completely on every
 * device, regardless of how many entries exist.
 */
async function selectAll(
  table: string,
  columns = '*',
): Promise<{ data: DbRow[] | null; error: { message: string } | null }> {
  const client = supabase
  if (!client) return { data: null, error: { message: 'Not configured' } }
  const rows: DbRow[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .order('id', { ascending: true })
      .range(offset, offset + SUPABASE_PAGE_SIZE - 1)
    if (error) return { data: null, error }
    const batch = (data ?? []) as DbRow[]
    rows.push(...batch)
    if (batch.length < SUPABASE_PAGE_SIZE) break
    offset += SUPABASE_PAGE_SIZE
  }
  return { data: rows, error: null }
}

/** Loads the account's saved preferences from the server, falling back to local settings. */
export async function getSettings(userId: string, fallback: StudySettings): Promise<StudySettings> {
  if (!supabase || !userId || userId === 'anonymous') return fallback
  try {
    const { data } = await supabase
      .from('profiles')
      .select('settings')
      .eq('id', userId)
      .maybeSingle()
    const remote = data?.settings as Partial<StudySettings> | null
    if (remote && typeof remote === 'object') return { ...DEFAULT_SETTINGS, ...remote }
  } catch {
    /* Offline fallback keeps local preferences usable. */
  }
  return fallback
}

/** Persists preferences on the server so every device shares the same settings. */
export async function saveSettings(userId: string, settings: StudySettings): Promise<void> {
  if (!supabase || !userId || userId === 'anonymous') return
  try {
    await supabase.from('profiles').update({ settings }).eq('id', userId)
  } catch {
    /* Local copy is already saved. */
  }
}

/** Supabase columns are snake_case; the app models are camelCase. */
function mapProgram(row: DbRow): Program {
  return {
    id: row.id as ProgramId,
    code: row.code ?? '',
    name: row.name ?? '',
    shortName: row.short_name ?? '',
    description: row.description ?? '',
    accent: ['indigo', 'cyan', 'emerald', 'amber', 'rose'].includes(row.accent)
      ? row.accent
      : 'indigo',
    glyph: row.glyph ?? '📘',
  }
}

function mapSubject(row: DbRow): Subject {
  return {
    id: row.id,
    programId: row.program_id as ProgramId,
    name: row.name ?? '',
    code: row.code ?? '',
    description: row.description ?? '',
    glyph: row.glyph ?? '📗',
  }
}

function mapTopic(row: DbRow): Topic {
  return {
    id: row.id,
    subjectId: row.subject_id ?? '',
    programId: row.program_id as ProgramId,
    name: row.name ?? '',
    description: row.description ?? '',
  }
}

function mapQuestion(row: DbRow): Question {
  return {
    id: row.id,
    programId: row.program_id as ProgramId,
    subjectId: row.subject_id ?? '',
    topicId: row.topic_id ?? '',
    prompt: row.prompt ?? '',
    options: Array.isArray(row.options) ? row.options : [],
    answerIndex: Number(row.answer_index ?? 0),
    explanation: row.explanation ?? '',
    difficulty: row.difficulty === 'easy' || row.difficulty === 'hard' ? row.difficulty : 'medium',
    source: row.source === 'generated' || row.source === 'manual' ? row.source : 'seed',
    generatedAt: row.generated_at ?? undefined,
    userId: row.user_id ?? undefined,
  }
}

function mapFlashcard(row: DbRow): Flashcard {
  return {
    id: row.id,
    programId: row.program_id as ProgramId,
    subjectId: row.subject_id ?? '',
    topicId: row.topic_id ?? '',
    front: row.front ?? '',
    back: row.back ?? '',
    source: row.source === 'generated' || row.source === 'manual' ? row.source : 'seed',
    generatedAt: row.generated_at ?? undefined,
    userId: row.user_id ?? undefined,
  }
}

function customQuestionsKey(userId: string): string {
  return `custom-questions:${userId}`
}

function customFlashcardsKey(userId: string): string {
  return `custom-flashcards:${userId}`
}

function sourceTextbooksKey(userId: string): string {
  return `source-textbooks:${userId}`
}

function selectedTextbooksKey(userId: string): string {
  return `selected-textbooks:${userId}`
}

function mapSourceTextbook(row: DbRow): SourceTextbook {
  const rawTopicIds = Array.isArray(row.topic_ids)
    ? row.topic_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : []
  const legacyTopicId = typeof row.topic_id === 'string' && row.topic_id.trim() ? row.topic_id : null
  const topicIds = rawTopicIds.length > 0 ? rawTopicIds : legacyTopicId ? [legacyTopicId] : []
  return {
    id: row.id,
    userId: row.user_id ?? '',
    title: row.title ?? '',
    author: row.author ?? '',
    edition: row.edition ?? '',
    programId: (row.program_id as ProgramId | null) ?? null,
    subjectId: row.subject_id ?? null,
    topicId: topicIds[0] ?? null,
    topicIds,
    referenceText: row.reference_text ?? '',
    fileName: row.file_name ?? undefined,
    filePath: row.pdf_path ?? undefined,
    createdAt: row.created_at ?? new Date().toISOString(),
  }
}

function sourceTextbookRow(item: SourceTextbook): DbRow {
  const topicIds = item.topicIds?.length
    ? [...new Set(item.topicIds)]
    : item.topicId
      ? [item.topicId]
      : []
  return {
    id: item.id,
    user_id: item.userId,
    title: item.title,
    author: item.author,
    edition: item.edition,
    program_id: item.programId,
    subject_id: item.subjectId,
    topic_id: topicIds[0] ?? null,
    topic_ids: topicIds,
    reference_text: item.referenceText,
    file_name: item.fileName ?? null,
    pdf_path: item.filePath ?? null,
    created_at: item.createdAt,
  }
}

/* -------------------------------------------------------------------------- */
/* Catalog                                                                    */
/* -------------------------------------------------------------------------- */

/** Flashcards generated/typed by one account and kept in that browser. */
export function getLocalFlashcards(userId: string): Flashcard[] {
  return readLocal<Flashcard[]>(customFlashcardsKey(userId), [])
}

/** Questions generated/typed by one account and kept in that browser. */
export function getLocalQuestions(userId: string): Question[] {
  const scoped = readLocal<Question[] | null>(customQuestionsKey(userId), null)
  if (scoped) return scoped
  // One-time migration from the old account-agnostic key.
  const legacy = readLocal<Question[] | null>('custom-questions', null)
  if (legacy?.length) {
    writeLocal(customQuestionsKey(userId), legacy)
    removeLocal('custom-questions')
    return legacy
  }
  return []
}

function withLocalContent(catalog: Catalog, userId: string): Catalog {
  const customQuestions = getLocalQuestions(userId)
  const customFlashcards = getLocalFlashcards(userId)
  const questionIds = new Set(catalog.questions.map((question) => question.id))
  const flashcardIds = new Set(catalog.flashcards.map((card) => card.id))
  return {
    ...catalog,
    questions: [
      ...catalog.questions,
      ...customQuestions.filter((question) => !questionIds.has(question.id)),
    ],
    flashcards: [
      ...catalog.flashcards,
      ...customFlashcards.filter((card) => !flashcardIds.has(card.id)),
    ],
  }
}

/**
 * Loads programs, subjects, topics, questions and flashcards.
 * Supabase is preferred when configured; any failure falls back to the bundled
 * demo catalog so the reviewer is always usable — including offline.
 */
export async function getCatalog(userId: string): Promise<Catalog> {
  if (!supabase) return withLocalContent(seedCatalog, userId)

  try {
    const [programs, subjects, topics, questions, flashcards] = await Promise.all([
      selectAll('programs'),
      selectAll('subjects'),
      selectAll('topics'),
      selectAll('questions'),
      selectAll('flashcards'),
    ])

    const results = [programs, subjects, topics, questions, flashcards]
    if (results.some((result) => result.error) || !programs.data?.length) {
      return withLocalContent(seedCatalog, userId)
    }

    return withLocalContent({
      programs: (programs.data ?? []).map(mapProgram),
      subjects: (subjects.data ?? []).map(mapSubject),
      topics: (topics.data ?? []).map(mapTopic),
      questions: (questions.data ?? []).map(mapQuestion),
      flashcards: (flashcards.data ?? []).map(mapFlashcard),
    }, userId)
  } catch {
    return withLocalContent(seedCatalog, userId)
  }
}

export interface QuestionSaveResult {
  saved: Question[]
  skippedCount: number
}

const QUESTION_SAVE_ERROR = 'Your questions could not be saved right now. Please try again.'

/** Persists one account's questions locally and, when available, to Supabase. */
export async function addQuestions(questions: Question[], userId: string): Promise<QuestionSaveResult> {
  if (questions.length === 0) return { saved: [], skippedCount: 0 }

  const known = [
    ...seedCatalog.questions,
    ...getLocalQuestions(userId),
  ]
  if (supabase) {
    try {
      const { data } = await selectAll('questions', 'prompt')
      if (data) {
        known.push(...data.map((row) => ({ prompt: row.prompt } as Question)))
      }
    } catch {
      /* Local and bundled content still protect against duplicates offline. */
    }
  }

  const seen = new Set(known.map((question) => normaliseSavedText(question.prompt)))
  const fresh = questions.filter((question) => {
    const key = normaliseSavedText(question.prompt)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (fresh.length === 0) return { saved: [], skippedCount: questions.length }

  const existing = getLocalQuestions(userId)
  const ids = new Set(existing.map((question) => question.id))
  // Keep the newest questions. The previous first-2,000 cap silently dropped
  // new items after a large bank was reached.
  const localQuestions = [...existing, ...fresh.filter((question) => !ids.has(question.id))]
  const localWriteSucceeded = writeLocal(customQuestionsKey(userId), localQuestions)
  const localSavedIds = new Set(getLocalQuestions(userId).map((question) => question.id))
  const locallySaved = fresh.filter((question) => localSavedIds.has(question.id))

  if (!supabase) {
    if (!localWriteSucceeded || locallySaved.length !== fresh.length) throw new Error(QUESTION_SAVE_ERROR)
    return { saved: fresh, skippedCount: questions.length - fresh.length }
  }

  let remoteSaved = false
  try {
    const { error } = await supabase.from('questions').upsert(
      fresh.map((question) => ({
        id: question.id,
        program_id: question.programId,
        subject_id: question.subjectId,
        topic_id: question.topicId,
        prompt: question.prompt,
        options: question.options,
        answer_index: question.answerIndex,
        explanation: question.explanation,
        difficulty: question.difficulty,
        // This path only handles user-created questions. Treat missing/seed
        // metadata as generated so the ownership policy accepts the insert.
        source: question.source === 'manual' ? 'manual' : 'generated',
        generated_at: question.generatedAt ?? null,
        user_id: userId,
      })),
    )
    remoteSaved = !error
  } catch {
    remoteSaved = false
  }

  // Local storage is the offline fallback and is merged into the catalog on
  // every load. Never claim success if neither persistence path accepted it.
  if (!remoteSaved && (!localWriteSucceeded || locallySaved.length !== fresh.length)) {
    throw new Error(QUESTION_SAVE_ERROR)
  }

  return { saved: fresh, skippedCount: questions.length - fresh.length }
}

/** Persists one account's flashcards locally and, when available, to Supabase. */
export async function addFlashcards(cards: Flashcard[], userId: string): Promise<void> {
  if (cards.length === 0) return

  const known = [
    ...seedCatalog.flashcards,
    ...getLocalFlashcards(userId),
  ]
  if (supabase) {
    try {
      const { data } = await selectAll('flashcards', 'front')
      if (data) {
        known.push(...data.map((row) => ({ front: row.front } as Flashcard)))
      }
    } catch {
      /* Local and bundled content still protect against duplicates offline. */
    }
  }

  const seen = new Set(known.map((card) => normaliseSavedText(card.front)))
  const fresh = cards.filter((card) => {
    const key = normaliseSavedText(card.front)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (fresh.length === 0) return

  const existing = getLocalFlashcards(userId)
  const ids = new Set(existing.map((card) => card.id))
  writeLocal(
    customFlashcardsKey(userId),
    [...existing, ...fresh.filter((card) => !ids.has(card.id))].slice(0, 4000),
  )

  if (!supabase) return
  try {
    const { error } = await supabase.from('flashcards').upsert(
      fresh.map((card) => ({
        id: card.id,
        program_id: card.programId,
        subject_id: card.subjectId,
        topic_id: card.topicId,
        front: card.front,
        back: card.back,
        source: card.source ?? 'generated',
        generated_at: card.generatedAt ?? null,
        user_id: userId,
      })),
    )
    if (error) console.warn('Could not sync flashcards to Supabase:', error.message)
  } catch {
    /* Local copy is already saved. */
  }
}

/** Canonical comparison key used to keep saved questions/cards globally unique. */
function normaliseSavedText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/* -------------------------------------------------------------------------- */
/* Attempts                                                                   */
/* -------------------------------------------------------------------------- */

function attemptsKey(userId: string): string {
  return `attempts:${userId}`
}

export async function getAttempts(userId: string): Promise<Attempt[]> {
  if (!supabase) return readLocal<Attempt[]>(attemptsKey(userId), [])

  try {
    const { data, error } = await supabase
      .from('attempts')
      .select('*')
      .eq('user_id', userId)
      .order('completed_at', { ascending: false })

    if (error || !data) return readLocal<Attempt[]>(attemptsKey(userId), [])

    return data.map((row) => ({
      id: row.id as string,
      userId: row.user_id as string,
      programId: row.program_id as Attempt['programId'],
      mode: row.mode as Attempt['mode'],
      topicId: (row.topic_id as string | null) ?? null,
      subjectId: (row.subject_id as string | null) ?? null,
      startedAt: row.started_at as string,
      completedAt: row.completed_at as string,
      durationSeconds: Number(row.duration_seconds ?? 0),
      score: Number(row.score ?? 0),
      total: Number(row.total ?? 0),
      answers: (row.answers ?? []) as Attempt['answers'],
    }))
  } catch {
    return readLocal<Attempt[]>(attemptsKey(userId), [])
  }
}

export async function saveAttempt(attempt: Attempt): Promise<void> {
  // Keep a local copy as well so progress survives a failed sync or offline use.
  const key = attemptsKey(attempt.userId)
  const existing = readLocal<Attempt[]>(key, [])
  writeLocal(key, [attempt, ...existing].slice(0, 200))

  if (!supabase) return

  try {
    await supabase.from('attempts').upsert({
      id: attempt.id,
      user_id: attempt.userId,
      program_id: attempt.programId,
      mode: attempt.mode,
      topic_id: attempt.topicId,
      subject_id: attempt.subjectId,
      started_at: attempt.startedAt,
      completed_at: attempt.completedAt,
      duration_seconds: attempt.durationSeconds,
      score: attempt.score,
      total: attempt.total,
      answers: attempt.answers,
    })
  } catch {
    /* Local copy is already persisted. */
  }
}

export async function clearAttempts(userId: string): Promise<void> {
  writeLocal(attemptsKey(userId), [])
  if (!supabase) return
  try {
    await supabase.from('attempts').delete().eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Exam dates                                                                 */
/* -------------------------------------------------------------------------- */

function examDatesKey(userId: string): string {
  return `exam-dates:${userId}`
}

function localExamDates(userId: string): ExamDate[] {
  return readLocal<ExamDate[]>(examDatesKey(userId), [])
}

function saveLocalExamDates(userId: string, dates: ExamDate[]): void {
  writeLocal(examDatesKey(userId), dates)
}

function mapExamDate(row: DbRow): ExamDate {
  return {
    id: row.id as string,
    programId: row.program_id as ProgramId,
    label: row.label ?? '',
    date: row.exam_at as string,
    createdAt: row.created_at as string,
  }
}

export async function getExamDates(userId: string): Promise<ExamDate[]> {
  const local = localExamDates(userId)
  if (!supabase) return local

  try {
    const { data, error } = await supabase
      .from('exam_dates')
      .select('*')
      .eq('user_id', userId)
      .order('exam_at', { ascending: true })
    if (error || !data) return local
    return data.map(mapExamDate)
  } catch {
    return local
  }
}

export interface ExamDateInput {
  programId: ProgramId
  label: string
  date: string
}

export async function addExamDate(input: ExamDateInput, userId: string): Promise<ExamDate> {
  const examDate: ExamDate = {
    id: createId(),
    programId: input.programId,
    label: input.label.trim(),
    date: new Date(input.date).toISOString(),
    createdAt: new Date().toISOString(),
  }
  saveLocalExamDates(userId, [...localExamDates(userId), examDate])

  if (supabase) {
    try {
      await supabase.from('exam_dates').insert({
        id: examDate.id,
        user_id: userId,
        program_id: examDate.programId,
        label: examDate.label,
        exam_at: examDate.date,
        created_at: examDate.createdAt,
      })
    } catch {
      /* Local copy is already saved. */
    }
  }
  return examDate
}

export async function deleteExamDate(id: string, userId: string): Promise<void> {
  saveLocalExamDates(userId, localExamDates(userId).filter((item) => item.id !== id))
  if (!supabase) return
  try {
    await supabase.from('exam_dates').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Study tasks / to-do                                                        */
/* -------------------------------------------------------------------------- */

function todosKey(userId: string): string {
  return `todos:${userId}`
}

function localTodos(userId: string): StudyTask[] {
  return readLocal<StudyTask[]>(todosKey(userId), [])
}

function saveLocalTodos(userId: string, tasks: StudyTask[]): void {
  writeLocal(todosKey(userId), tasks)
}

function mapTodo(row: DbRow): StudyTask {
  return {
    id: row.id as string,
    title: row.title ?? '',
    notes: row.notes ?? '',
    date: row.task_date ?? '',
    time: row.task_time ?? '',
    programId: (row.program_id as ProgramId | null) ?? null,
    done: Boolean(row.done),
    repeat: (row.repeat as StudyTask['repeat']) ?? 'none',
    endDate: typeof row.end_date === 'string' ? row.end_date : null,
    repeatDays: Array.isArray(row.repeat_days) ? row.repeat_days : [],
    seriesId: typeof row.series_id === 'string' ? row.series_id : null,
    createdAt: row.created_at ?? '',
  }
}

function todoRow(task: StudyTask, userId: string) {
  return {
    id: task.id,
    user_id: userId,
    title: task.title,
    notes: task.notes,
    task_date: task.date,
    task_time: task.time,
    program_id: task.programId,
    done: task.done,
    repeat: task.repeat,
    end_date: task.endDate ?? null,
    repeat_days: task.repeatDays ?? [],
    series_id: task.seriesId ?? null,
    created_at: task.createdAt,
  }
}

export async function getTodos(userId: string): Promise<StudyTask[]> {
  const local = localTodos(userId)
  if (!supabase) return local
  try {
    const { data, error } = await supabase
      .from('todos')
      .select('*')
      .eq('user_id', userId)
      .order('task_date', { ascending: true })
    if (error || !data) return local
    return data.map(mapTodo)
  } catch {
    return local
  }
}

export async function saveTodo(task: StudyTask, userId: string): Promise<void> {
  const current = localTodos(userId)
  const next = current.some((item) => item.id === task.id)
    ? current.map((item) => (item.id === task.id ? task : item))
    : [...current, task]
  saveLocalTodos(userId, next)

  if (!supabase) return
  try {
    const row = todoRow(task, userId)
    const { error } = await supabase.from('todos').upsert(row)
    // Backward-compatible: if the series_id migration hasn't been applied yet,
    // retry without it so task sync still works.
    if (error && /series_id/i.test(error.message)) {
      const { series_id: _ignored, ...legacy } = row as Record<string, unknown>
      await supabase.from('todos').upsert(legacy)
    }
  } catch {
    /* Local copy is already saved. */
  }
}

export async function deleteTodo(id: string, userId: string): Promise<void> {
  saveLocalTodos(userId, localTodos(userId).filter((item) => item.id !== id))
  if (!supabase) return
  try {
    await supabase.from('todos').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Events and activities                                                      */
/* -------------------------------------------------------------------------- */

function eventsKey(userId: string): string {
  return `events:${userId}`
}

function localEvents(userId: string): CalendarEvent[] {
  return readLocal<CalendarEvent[]>(eventsKey(userId), [])
}

function mapEvent(row: DbRow): CalendarEvent {
  return {
    id: row.id as string,
    userId: row.user_id ?? '',
    title: row.title ?? '',
    date: row.event_date ?? '',
    time: row.event_time ?? '',
    description: row.description ?? '',
    createdAt: row.created_at ?? '',
  }
}

export async function getEvents(userId: string): Promise<CalendarEvent[]> {
  const local = localEvents(userId)
  if (!supabase) return local
  try {
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .eq('user_id', userId)
      .order('event_date', { ascending: true })
    if (error || !data) return local
    return data.map(mapEvent)
  } catch {
    return local
  }
}

export interface CalendarEventInput {
  title: string
  date: string
  time: string
  description: string
}

export function addEvent(input: CalendarEventInput, userId: string): CalendarEvent {
  const event: CalendarEvent = {
    ...input,
    id: `event-${createId()}`,
    userId,
    createdAt: new Date().toISOString(),
  }
  writeLocal(eventsKey(userId), [...localEvents(userId), event].slice(0, 1000))
  if (supabase) {
    // Persist in the background so the UI reflects the new event immediately.
    void supabase
      .from('events')
      .insert({
        id: event.id,
        user_id: event.userId,
        title: event.title,
        event_date: event.date,
        event_time: event.time,
        description: event.description,
        created_at: event.createdAt,
      })
      .then(({ error }) => {
        if (error) console.warn('Could not sync event to Supabase:', error.message)
      })
  }
  return event
}

export async function updateEvent(event: CalendarEvent, userId: string): Promise<void> {
  const current = localEvents(userId)
  const next = current.some((item) => item.id === event.id)
    ? current.map((item) => (item.id === event.id ? event : item))
    : [...current, event]
  writeLocal(eventsKey(userId), next)
  if (!supabase) return
  try {
    await supabase.from('events').upsert({
      id: event.id,
      user_id: event.userId,
      title: event.title,
      event_date: event.date,
      event_time: event.time,
      description: event.description,
      created_at: event.createdAt,
    })
  } catch {
    /* Local copy is already saved. */
  }
}

export async function deleteEvent(id: string, userId: string): Promise<void> {
  writeLocal(eventsKey(userId), localEvents(userId).filter((item) => item.id !== id))
  if (!supabase) return
  try {
    await supabase.from('events').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Study timer sessions and weekly targets                                    */
/* -------------------------------------------------------------------------- */

export const DEFAULT_STUDY_TARGETS: WeeklyStudyTargets = {
  0: 120, // Sunday
  1: 240, // Monday
  2: 480, // Tuesday
  3: 240, // Wednesday
  4: 240, // Thursday
  5: 240, // Friday
  6: 120, // Saturday
}

function studySessionsKey(userId: string): string {
  return `study-sessions:${userId}`
}

function studyTargetsKey(userId: string): string {
  return `study-targets:${userId}`
}

function localStudySessions(userId: string): StudySession[] {
  return readLocal<StudySession[]>(studySessionsKey(userId), [])
}

function mapStudySession(row: DbRow): StudySession {
  return {
    id: row.id as string,
    userId: row.user_id ?? '',
    date: row.session_date ?? '',
    durationSeconds: Number(row.duration_seconds ?? 0),
    note: row.note ?? '',
    createdAt: row.created_at ?? '',
  }
}

export async function getStudySessions(userId: string): Promise<StudySession[]> {
  const local = localStudySessions(userId)
  if (!supabase) return local
  try {
    const { data, error } = await supabase
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('session_date', { ascending: true })
    if (error || !data) return local
    return data.map(mapStudySession)
  } catch {
    return local
  }
}

export function addStudySession(
  input: { date: string; durationSeconds: number; note: string },
  userId: string,
): StudySession {
  const session: StudySession = {
    ...input,
    id: `study-${createId()}`,
    userId,
    createdAt: new Date().toISOString(),
  }
  writeLocal(studySessionsKey(userId), [...localStudySessions(userId), session].slice(0, 2000))
  if (supabase) {
    void supabase
      .from('study_sessions')
      .insert({
        id: session.id,
        user_id: session.userId,
        session_date: session.date,
        duration_seconds: session.durationSeconds,
        note: session.note,
        created_at: session.createdAt,
      })
      .then(({ error }) => {
        if (error) console.warn('Could not sync study session to Supabase:', error.message)
      })
  }
  return session
}

export async function deleteStudySession(id: string, userId: string): Promise<void> {
  writeLocal(studySessionsKey(userId), localStudySessions(userId).filter((item) => item.id !== id))
  if (!supabase) return
  try {
    await supabase.from('study_sessions').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

export async function getStudyTargets(userId: string): Promise<WeeklyStudyTargets> {
  const local = readLocal<WeeklyStudyTargets | null>(studyTargetsKey(userId), null)
  if (!supabase) return local ?? DEFAULT_STUDY_TARGETS
  try {
    const { data, error } = await supabase
      .from('study_targets')
      .select('targets')
      .eq('user_id', userId)
      .maybeSingle()
    if (error || !data?.targets) return local ?? DEFAULT_STUDY_TARGETS
    return { ...DEFAULT_STUDY_TARGETS, ...(data.targets as WeeklyStudyTargets) }
  } catch {
    return local ?? DEFAULT_STUDY_TARGETS
  }
}

export function saveStudyTargets(targets: WeeklyStudyTargets, userId: string): void {
  writeLocal(studyTargetsKey(userId), targets)
  if (!supabase) return
  void supabase
    .from('study_targets')
    .upsert({ user_id: userId, targets, updated_at: new Date().toISOString() })
    .then(({ error }) => {
      if (error) console.warn('Could not sync study targets to Supabase:', error.message)
    })
}

/* -------------------------------------------------------------------------- */
/* Study notes                                                                */
/* -------------------------------------------------------------------------- */

function notesKey(userId: string): string {
  return `notes:${userId}`
}

function localNotes(userId: string): StudyNote[] {
  return readLocal<StudyNote[]>(notesKey(userId), [])
}

function mapNote(row: DbRow): StudyNote {
  return {
    id: row.id as string,
    userId: row.user_id ?? '',
    programId: row.program_id as ProgramId,
    subjectId: row.subject_id ?? '',
    topicId: row.topic_id ?? '',
    title: row.title ?? '',
    blocks: Array.isArray(row.blocks) ? row.blocks : [],
    label: row.label ?? '',
    labelColor: row.label_color ?? '#6366f1',
    position: Number(row.position ?? 0),
    verified: Boolean(row.verified),
    source: row.source === 'generated' ? 'generated' : 'manual',
    createdAt: row.created_at ?? '',
  }
}

function noteRow(note: StudyNote) {
  return {
    id: note.id,
    user_id: note.userId,
    program_id: note.programId,
    subject_id: note.subjectId,
    topic_id: note.topicId,
    title: note.title,
    blocks: note.blocks,
    label: note.label ?? '',
    label_color: note.labelColor ?? '#6366f1',
    position: note.position ?? 0,
    verified: note.verified,
    source: note.source,
    created_at: note.createdAt,
  }
}

function noteOrderKey(userId: string): string {
  return `notes-order:${userId}`
}

export function getLocalNoteOrder(userId: string): string[] {
  return readLocal<string[]>(noteOrderKey(userId), [])
}

function sortByOrder(userId: string, notes: StudyNote[]): StudyNote[] {
  const order = getLocalNoteOrder(userId)
  return [...notes].sort((a, b) => {
    const ai = order.indexOf(a.id)
    const bi = order.indexOf(b.id)
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    }
    return a.position - b.position || b.createdAt.localeCompare(a.createdAt)
  })
}

export async function getNotes(userId: string): Promise<StudyNote[]> {
  const local = sortByOrder(userId, localNotes(userId))
  if (!supabase) return local
  try {
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', userId)
      .order('position', { ascending: true })
    if (error || !data) return local
    return sortByOrder(userId, data.map(mapNote))
  } catch {
    return local
  }
}

export async function saveNoteOrder(order: string[], userId: string): Promise<void> {
  writeLocal(noteOrderKey(userId), order)
  const client = supabase
  if (!client) return
  try {
    await Promise.all(order.map((id, index) =>
      client.from('notes').update({ position: index }).eq('id', id).eq('user_id', userId),
    ))
  } catch {
    /* Local order is already saved. */
  }
}

function persistLocalNotes(userId: string, notes: StudyNote[]): void {
  writeLocal(notesKey(userId), notes.slice(0, 500))
}

export async function saveNote(note: StudyNote, userId: string): Promise<void> {
  const current = localNotes(userId)
  persistLocalNotes(userId, current.some((item) => item.id === note.id)
    ? current.map((item) => (item.id === note.id ? note : item))
    : [note, ...current])

  if (!supabase) return
  try {
    await supabase.from('notes').upsert(noteRow(note))
  } catch {
    /* Local copy is already saved. */
  }
}

export async function deleteNote(id: string, userId: string): Promise<void> {
  persistLocalNotes(userId, localNotes(userId).filter((item) => item.id !== id))
  if (!supabase) return
  try {
    await supabase.from('notes').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Feedback                                                                   */
/* -------------------------------------------------------------------------- */

function feedbackKey(userId: string): string {
  return `feedback:${userId}`
}

function localFeedback(userId: string): FeedbackItem[] {
  return readLocal<FeedbackItem[]>(feedbackKey(userId), [])
}

function allLocalFeedback(): FeedbackItem[] {
  const items: FeedbackItem[] = []
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      if (!key?.startsWith('studdi:feedback:')) continue
      const raw = window.localStorage.getItem(key)
      if (raw) items.push(...(JSON.parse(raw) as FeedbackItem[]))
    }
  } catch {
    /* no-op */
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function mapFeedback(row: DbRow): FeedbackItem {
  return {
    id: row.id as string,
    userId: row.user_id ?? '',
    userName: row.user_name ?? '',
    userEmail: row.user_email ?? '',
    type: row.type ?? 'feedback',
    subject: row.subject ?? '',
    message: row.message ?? '',
    rating: row.rating ?? null,
    programId: (row.program_id as ProgramId | null) ?? null,
    status: row.status ?? 'open',
    createdAt: row.created_at ?? '',
  }
}

function feedbackRow(item: FeedbackItem) {
  return {
    id: item.id,
    user_id: item.userId,
    user_name: item.userName,
    user_email: item.userEmail,
    type: item.type,
    subject: item.subject,
    message: item.message,
    rating: item.rating,
    program_id: item.programId,
    status: item.status,
    created_at: item.createdAt,
  }
}

export async function getFeedback(userId: string, isAdmin: boolean): Promise<FeedbackItem[]> {
  if (!supabase) return isAdmin ? allLocalFeedback() : localFeedback(userId)
  try {
    let query = supabase.from('feedback').select('*')
    if (!isAdmin) query = query.eq('user_id', userId)
    const { data, error } = await query.order('created_at', { ascending: false })
    if (error || !data) return isAdmin ? allLocalFeedback() : localFeedback(userId)
    return data.map(mapFeedback)
  } catch {
    return isAdmin ? allLocalFeedback() : localFeedback(userId)
  }
}

export async function submitFeedback(item: FeedbackItem): Promise<void> {
  writeLocal(feedbackKey(item.userId), [item, ...localFeedback(item.userId)].slice(0, 200))
  if (!supabase) return
  try {
    await supabase.from('feedback').insert(feedbackRow(item))
  } catch {
    /* Local copy is already saved. */
  }
}

export async function updateFeedbackStatus(
  id: string,
  status: FeedbackStatus,
  userId: string,
  isAdmin: boolean,
): Promise<void> {
  const updateLocal = (items: FeedbackItem[]) =>
    items.map((item) => (item.id === id ? { ...item, status } : item))
  writeLocal(feedbackKey(userId), updateLocal(localFeedback(userId)))
  if (isAdmin) {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      if (!key?.startsWith('studdi:feedback:') || key === feedbackKey(userId)) continue
      const raw = window.localStorage.getItem(key)
      if (raw) writeLocal(key.slice('studdi:'.length), updateLocal(JSON.parse(raw) as FeedbackItem[]))
    }
  }
  if (!supabase) return
  try {
    await supabase.from('feedback').update({ status }).eq('id', id)
  } catch {
    /* no-op */
  }
}

/* -------------------------------------------------------------------------- */
/* Source textbooks                                                           */
/* -------------------------------------------------------------------------- */

function localSourceTextbooks(userId: string): SourceTextbook[] {
  return readLocal<SourceTextbook[]>(sourceTextbooksKey(userId), []).map((item) => {
    const topicIds = Array.isArray(item.topicIds) && item.topicIds.length > 0
      ? item.topicIds
      : item.topicId
        ? [item.topicId]
        : []
    return { ...item, topicId: topicIds[0] ?? null, topicIds }
  })
}

export async function getSourceTextbooks(userId: string): Promise<SourceTextbook[]> {
  const local = localSourceTextbooks(userId)
  if (!supabase) return local
  try {
    const { data, error } = await supabase
      .from('source_textbooks')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (error || !data) return local
    const merged = new Map(data.map((row) => [row.id as string, mapSourceTextbook(row)]))
    for (const item of local) if (!merged.has(item.id)) merged.set(item.id, item)
    const items = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    writeLocal(sourceTextbooksKey(userId), items)
    return items
  } catch {
    return local
  }
}

export async function saveSourceTextbook(item: SourceTextbook): Promise<void> {
  const items = [item, ...localSourceTextbooks(item.userId).filter((row) => row.id !== item.id)].slice(0, 100)
  writeLocal(sourceTextbooksKey(item.userId), items)
  if (!supabase) return
  try {
    const row = sourceTextbookRow(item)
    const { error } = await supabase.from('source_textbooks').upsert(row, { onConflict: 'id' })
    if (error) {
      if (/topic_ids|topic_id|pdf_path/i.test(error.message)) {
        const fallback = { ...row }
        if (/topic_ids/i.test(error.message)) delete fallback.topic_ids
        if (/\btopic_id\b/i.test(error.message)) delete fallback.topic_id
        if (/pdf_path/i.test(error.message)) delete fallback.pdf_path
        const retry = await supabase.from('source_textbooks').upsert(fallback, { onConflict: 'id' })
        if (retry.error) {
          console.warn('Could not sync source textbook to Supabase:', retry.error.message)
        } else {
          console.warn('Synced source textbook without newer columns; run migration 018_source_textbooks_topic_and_storage.sql.')
        }
      } else {
        console.warn('Could not sync source textbook to Supabase:', error.message)
      }
    }
  } catch {
    /* Local copy is already saved. */
  }
}

export async function deleteSourceTextbook(id: string, userId: string): Promise<void> {
  writeLocal(sourceTextbooksKey(userId), localSourceTextbooks(userId).filter((row) => row.id !== id))
  writeLocal(selectedTextbooksKey(userId), getSelectedTextbookIds(userId).filter((selected) => selected !== id))
  if (!supabase) return
  try {
    await supabase.from('source_textbooks').delete().eq('id', id).eq('user_id', userId)
  } catch {
    /* Local copy is already removed. */
  }
}

export function getSelectedTextbookIds(userId: string): string[] {
  return readLocal<string[]>(selectedTextbooksKey(userId), [])
}

export function setSelectedTextbookIds(userId: string, ids: string[]): void {
  writeLocal(selectedTextbooksKey(userId), ids)
}
