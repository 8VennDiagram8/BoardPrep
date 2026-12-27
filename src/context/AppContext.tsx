import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { seedCatalog } from '../data/seed'
import {
  addEvent,
  addExamDate,
  addQuestions,
  addStudySession,
  clearAttempts,
  DEFAULT_STUDY_TARGETS,
  deleteEvent,
  deleteExamDate,
  deleteStudySession,
  addFlashcards,
  deleteTodo,
  getAttempts,
  getCatalog,
  deleteNote,
  getEvents,
  getExamDates,
  getFeedback,
  getNotes,
  getStudySessions,
  getStudyTargets,
  getSelectedTextbookIds,
  getSettings,
  getSourceTextbooks,
  getTodos,
  deleteSourceTextbook,
  saveSourceTextbook,
  setSelectedTextbookIds,
  saveAttempt,
  saveNote,
  saveNoteOrder,
  saveSettings,
  saveStudyTargets,
  saveTodo,
  submitFeedback,
  updateEvent,
  updateFeedbackStatus,
  type ExamDateInput,
  type QuestionSaveResult,
} from '../lib/api'
import { subscribeTextbookUpdates } from '../lib/jobs'
import { readLocal, removeLocal, writeLocal } from '../lib/local'
import { publishClientState, subscribeAccountRealtime, type SyncTable } from '../lib/realtime'
import { DEFAULT_SETTINGS } from '../lib/types'
import type {
  Attempt,
  CalendarEvent,
  Catalog,
  ExamDate,
  FeedbackItem,
  FeedbackStatus,
  FeedbackType,
  Flashcard,
  Program,
  ProgramId,
  Question,
  SourceTextbook,
  StudyNote,
  StudySession,
  StudySettings,
  StudyTask,
  TextbookReference,
  WeeklyStudyTargets,
  Subject,
  Topic,
} from '../lib/types'
import { isRepeatingTask, nextOccurrenceDate, percent, taskDisplayDate } from '../lib/utils'
import { useAuth } from './AuthContext'

function settingsKey(userId: string): string {
  return `settings:${userId}`
}

function loadSettings(userId: string): StudySettings {
  // Merge with defaults so settings saved before new options existed still load.
  const scoped = readLocal<Partial<StudySettings> | null>(settingsKey(userId), null)
  if (scoped) return { ...DEFAULT_SETTINGS, ...scoped }
  const legacy = readLocal<Partial<StudySettings> | null>('settings', null)
  if (legacy) {
    const merged = { ...DEFAULT_SETTINGS, ...legacy }
    writeLocal(settingsKey(userId), merged)
    removeLocal('settings')
    return merged
  }
  return DEFAULT_SETTINGS
}

export interface TopicMastery {
  answered: number
  correct: number
  accuracy: number
  attempts: number
  lastPracticed: string | null
}

export interface ProgramMastery {
  answered: number
  correct: number
  accuracy: number
  topicsTouched: number
  topicsTotal: number
  lastPracticed: string | null
}

interface AppContextValue {
  /** True until all initial account data has loaded; used to avoid flashing seed/empty data. */
  loading: boolean
  catalog: Catalog
  /** Programs this account may use (admin and guests get all). */
  availablePrograms: Program[]
  isProgramAvailable: (id: ProgramId | string | undefined) => boolean
  isAdmin: boolean
  /** Guests can browse content but cannot take practice sessions. */
  isGuest: boolean
  /** Only this account can open the feedback inbox. */
  feedbackAdmin: boolean
  attempts: Attempt[]
  loadingAttempts: boolean
  examDates: ExamDate[]
  todos: StudyTask[]
  events: CalendarEvent[]
  studySessions: StudySession[]
  studyTargets: WeeklyStudyTargets
  feedback: FeedbackItem[]
  notes: StudyNote[]
  /** User-owned textbooks available as AI references. */
  sourceTextbooks: SourceTextbook[]
  /** IDs of textbooks currently used for generation and note fetching. */
  selectedTextbookIds: string[]
  /** Active textbook references in compact form for AI requests. */
  activeReferences: TextbookReference[]
  /** Selected textbooks scoped to a program/subject/topic, ordered most-specific first. */
  referencesForTarget: (programId: ProgramId, subjectId?: string | null, topicId?: string | null) => TextbookReference[]
  saveSourceTextbook: (item: SourceTextbook) => Promise<void>
  deleteSourceTextbook: (id: string) => Promise<void>
  setSelectedTextbookIds: (ids: string[]) => void
  settings: StudySettings
  updateSettings: (patch: Partial<StudySettings>) => void
  recordAttempt: (attempt: Attempt) => Promise<void>
  clearProgress: () => Promise<void>
  addExamDate: (input: ExamDateInput) => Promise<ExamDate>
  removeExamDate: (id: string) => Promise<void>
  addTodo: (input: Pick<StudyTask, 'title' | 'notes' | 'date' | 'time' | 'programId' | 'repeat' | 'endDate' | 'repeatDays'>) => Promise<StudyTask>
  editTodo: (task: StudyTask) => Promise<void>
  toggleTodo: (id: string) => Promise<void>
  removeTodo: (id: string) => Promise<void>
  addEvent: (input: { title: string; date: string; time: string; description: string }) => Promise<CalendarEvent>
  editEvent: (event: CalendarEvent) => Promise<void>
  removeEvent: (id: string) => Promise<void>
  logStudySession: (input: { date: string; durationSeconds: number; note: string }) => StudySession
  removeStudySession: (id: string) => Promise<void>
  setStudyTargets: (targets: WeeklyStudyTargets) => void
  sendFeedback: (input: {
    type: FeedbackType
    subject: string
    message: string
    rating: number | null
    programId: ProgramId | null
  }) => Promise<FeedbackItem>
  setFeedbackStatus: (id: string, status: FeedbackStatus) => Promise<void>
  storeNote: (note: StudyNote) => Promise<void>
  removeNote: (id: string) => Promise<void>
  reorderNotes: (ids: string[]) => Promise<void>
  addQuestions: (questions: Question[]) => Promise<QuestionSaveResult>
  addFlashcards: (cards: Flashcard[]) => Promise<void>
  refreshCatalog: () => Promise<void>
  program: (id: ProgramId | string | undefined) => Program | undefined
  subject: (id: string | undefined) => Subject | undefined
  topic: (id: string | undefined) => Topic | undefined
  subjectsForProgram: (programId: ProgramId) => Subject[]
  topicsForSubject: (subjectId: string) => Topic[]
  questionsForTopic: (topicId: string) => Question[]
  questionsForProgram: (programId: ProgramId) => Question[]
  flashcardsForProgram: (programId: ProgramId) => Flashcard[]
  attemptsForProgram: (programId: ProgramId) => Attempt[]
  topicMastery: (topicId: string) => TopicMastery
  programMastery: (programId: ProgramId) => ProgramMastery
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const { user, refreshProfile } = useAuth()
  const userId = user?.id ?? 'anonymous'
  const isAdmin = Boolean(user?.isAdmin) || user?.email?.toLowerCase() === 'venjrd@gmail.com'
  const feedbackAdmin = user?.email?.toLowerCase() === 'venjrd@gmail.com'
  const isGuest = Boolean(user?.isGuest)
  const [catalog, setCatalog] = useState<Catalog>(seedCatalog)
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [loadingAttempts, setLoadingAttempts] = useState(false)
  const [examDates, setExamDates] = useState<ExamDate[]>([])
  const [todos, setTodos] = useState<StudyTask[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [studySessions, setStudySessions] = useState<StudySession[]>([])
  const [studyTargets, setStudyTargetsState] = useState<WeeklyStudyTargets>(DEFAULT_STUDY_TARGETS)
  const [feedback, setFeedback] = useState<FeedbackItem[]>([])
  const [notes, setNotes] = useState<StudyNote[]>([])
  const [sourceTextbooks, setSourceTextbooks] = useState<SourceTextbook[]>([])
  const [selectedTextbookIds, setSelectedIds] = useState<string[]>(() => getSelectedTextbookIds(userId))
  const [settings, setSettings] = useState<StudySettings>(() => loadSettings(userId))
  const [settingsOwner, setSettingsOwner] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const catalogRequestRef = useRef(0)

  // Hydrate every account slice together before rendering routes so no page
  // ever flashes seed/empty data (e.g. lower question counts or shuffled cards).
  useEffect(() => {
    let active = true
    const requestId = ++catalogRequestRef.current
    setLoading(true)
    setAttempts([])
    setEvents([])
    setStudySessions([])
    setLoadingAttempts(userId !== 'anonymous')

    void Promise.all([
      getCatalog(userId),
      getAttempts(userId),
      getExamDates(userId),
      getTodos(userId),
      getEvents(userId),
      getFeedback(userId, feedbackAdmin),
      getNotes(userId),
      getStudySessions(userId),
      getStudyTargets(userId),
      getSourceTextbooks(userId),
      getSettings(userId, loadSettings(userId)),
    ]).then(([nextCatalog, nextAttempts, examDates, todos, events, feedback, notes, sessions, targets, textbooks, remoteSettings]) => {
      // A save can finish while this initial load is in flight.
      // Do not let a stale response erase newly saved data.
      if (!active || requestId !== catalogRequestRef.current) return
      setCatalog(nextCatalog)
      setAttempts(nextAttempts)
      setExamDates(examDates)
      setTodos(todos)
      setEvents((current) => {
        const merged = new Map(events.map((item) => [item.id, item]))
        for (const item of current) merged.set(item.id, item)
        return [...merged.values()].sort(
          (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
        )
      })
      setFeedback(feedback)
      setNotes(notes)
      setStudySessions((current) => {
        const merged = new Map(sessions.map((item) => [item.id, item]))
        for (const item of current) merged.set(item.id, item)
        return [...merged.values()].sort((a, b) => a.date.localeCompare(b.date))
      })
      setStudyTargetsState(targets)
      setSourceTextbooks(textbooks)
      // Preferences are shared across the account's devices, with local fallback.
      setSettings(remoteSettings)
      setSettingsOwner(userId)
      setSelectedIds(getSelectedTextbookIds(userId))
      setLoadingAttempts(false)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [userId, feedbackAdmin])

  useEffect(() => {
    if (settingsOwner !== userId) return
    writeLocal(settingsKey(userId), settings)
    document.documentElement.classList.toggle('dark', settings.theme === 'dark')
  }, [settings, settingsOwner, userId])

  useEffect(() => subscribeTextbookUpdates((item, selectedIds) => {
    if (item.userId !== userId) return
    setSourceTextbooks((current) =>
      [item, ...current.filter((row) => row.id !== item.id)].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    )
    if (selectedIds) setSelectedIds(selectedIds)
  }), [userId])

  // Keep the web app and mobile PWA in sync in real time for the same account.
  useEffect(() => {
    if (userId === 'anonymous') return
    const timers = new Map<SyncTable, ReturnType<typeof setTimeout>>()

    const refreshFor = (table: SyncTable) => {
      switch (table) {
        case 'programs':
        case 'subjects':
        case 'topics':
        case 'questions':
        case 'flashcards': {
          catalogRequestRef.current += 1
          void getCatalog(userId).then((next) => setCatalog(next))
          break
        }
        case 'attempts':
          void getAttempts(userId).then(setAttempts)
          break
        case 'exam_dates':
          void getExamDates(userId).then(setExamDates)
          break
        case 'todos':
          void getTodos(userId).then(setTodos)
          break
        case 'events':
          void getEvents(userId).then(setEvents)
          break
        case 'study_sessions':
          void getStudySessions(userId).then(setStudySessions)
          break
        case 'study_targets':
          void getStudyTargets(userId).then(setStudyTargetsState)
          break
        case 'notes':
          void getNotes(userId).then(setNotes)
          break
        case 'feedback':
          void getFeedback(userId, feedbackAdmin).then(setFeedback)
          break
        case 'source_textbooks':
          void getSourceTextbooks(userId).then(setSourceTextbooks)
          break
        case 'profiles':
          void refreshProfile()
          void getSettings(userId, loadSettings(userId)).then(setSettings)
          break
      }
    }

    const unsubscribe = subscribeAccountRealtime(userId, {
      onTableChange: (table) => {
        const pending = timers.get(table)
        if (pending) clearTimeout(pending)
        timers.set(table, setTimeout(() => {
          timers.delete(table)
          refreshFor(table)
        }, 150))
      },
      onClientState: (kind, value) => {
        if (kind === 'settings') {
          setSettings(value as StudySettings)
        } else if (kind === 'selected-textbooks') {
          const ids = Array.isArray(value) ? (value as string[]) : []
          setSelectedIds(ids)
          setSelectedTextbookIds(userId, ids)
        } else if (kind === 'known') {
          const known = Array.isArray(value) ? (value as string[]) : []
          writeLocal(`known:${userId}`, known)
          window.dispatchEvent(new CustomEvent('studdi:known-sync', { detail: known }))
        }
      },
    })

    // Same-browser tabs stay live even in demo/offline mode (localStorage only).
    const suffix = `:${userId}`
    const onStorage = (event: StorageEvent) => {
      if (!event.key || !event.key.endsWith(suffix)) return
      const key = event.key.slice(0, -suffix.length)
      let parsed: unknown = null
      if (event.newValue) {
        try {
          parsed = JSON.parse(event.newValue)
        } catch {
          return
        }
      }
      if (key === 'studdi:settings') setSettings(parsed as StudySettings)
      else if (key === 'studdi:selected-textbooks') setSelectedIds(Array.isArray(parsed) ? (parsed as string[]) : [])
      else if (key === 'studdi:known') window.dispatchEvent(new CustomEvent('studdi:known-sync', { detail: parsed }))
    }
    window.addEventListener('storage', onStorage)

    return () => {
      unsubscribe()
      window.removeEventListener('storage', onStorage)
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [userId, feedbackAdmin, refreshProfile])

  const updateSettings = useCallback((patch: Partial<StudySettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch }
      publishClientState(userId, 'settings', next)
      void saveSettings(userId, next)
      return next
    })
  }, [userId])

  const recordAttempt = useCallback(
    async (attempt: Attempt) => {
      const complete: Attempt = { ...attempt, userId }
      setAttempts((current) => [complete, ...current])
      await saveAttempt(complete)
    },
    [userId],
  )

  const clearProgress = useCallback(async () => {
    if (userId === 'anonymous') return
    await clearAttempts(userId)
    setAttempts([])
  }, [userId])

  const createExamDate = useCallback(
    async (input: ExamDateInput) => {
      const saved = await addExamDate(input, userId)
      setExamDates((current) =>
        [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      )
      return saved
    },
    [userId],
  )

  const removeExamDate = useCallback(
    async (id: string) => {
      await deleteExamDate(id, userId)
      setExamDates((current) => current.filter((item) => item.id !== id))
    },
    [userId],
  )

  const addGeneratedFlashcards = useCallback(
    async (cards: Flashcard[]) => {
      await addFlashcards(cards, userId)
      setCatalog((current) => {
        const ids = new Set(current.flashcards.map((card) => card.id))
        return {
          ...current,
          flashcards: [...current.flashcards, ...cards.filter((card) => !ids.has(card.id))],
        }
      })
    },
    [userId],
  )

  const createTodo = useCallback(
    async (input: Pick<StudyTask, 'title' | 'notes' | 'date' | 'time' | 'programId' | 'repeat' | 'endDate' | 'repeatDays'>) => {
      const task: StudyTask = {
        ...input,
        id: `todo-${userId}-${Date.now()}`,
        done: false,
        repeat: input.repeat ?? 'none',
        createdAt: new Date().toISOString(),
      }
      await saveTodo(task, userId)
      setTodos((current) => [...current, task])
      return task
    },
    [userId],
  )

  const editTodo = useCallback(
    async (task: StudyTask) => {
      setTodos((current) => current.map((item) => (item.id === task.id ? task : item)))
      await saveTodo(task, userId)
    },
    [userId],
  )

  const toggleTodo = useCallback(
    async (id: string) => {
      const task = todos.find((item) => item.id === id)
      if (!task) return

      // Repeating tasks behave as a deck: completing the top (earliest) occurrence
      // records that occurrence in history and advances the series to the next date,
      // so the next occurrence stays in the same pending slot.
      if (isRepeatingTask(task) && !task.done) {
        const occurrenceDate = taskDisplayDate(task)
        const seriesId = task.seriesId ?? task.id
        const completed: StudyTask = {
          ...task,
          id: `todo-${userId}-${Date.now()}-occ`,
          done: true,
          date: occurrenceDate,
          seriesId,
          createdAt: new Date().toISOString(),
        }
        const nextDate = nextOccurrenceDate(task, occurrenceDate)
        if (nextDate) {
          const advanced: StudyTask = {
            ...task,
            done: false,
            date: nextDate,
            seriesId,
          }
          setTodos((current) => [...current.filter((item) => item.id !== task.id), completed, advanced])
          await Promise.all([saveTodo(completed, userId), saveTodo(advanced, userId)])
        } else {
          // No future occurrence (past end date): keep the completed record only.
          setTodos((current) => [...current.filter((item) => item.id !== task.id), completed])
          await saveTodo(completed, userId)
        }
        return
      }

      // Undo a completed series occurrence: restore it to pending and remove the
      // advanced pending master for the same series so it returns to its own date.
      if (task.done && task.seriesId) {
        const restored: StudyTask = { ...task, done: false }
        const duplicatePending = todos.filter(
          (item) => !item.done && item.id !== task.id && (item.seriesId ?? item.id) === task.seriesId,
        )
        setTodos((current) => [
          ...current.filter((item) => item.id !== task.id && !duplicatePending.some((d) => d.id === item.id)),
          restored,
        ])
        await saveTodo(restored, userId)
        await Promise.all(duplicatePending.map((item) => deleteTodo(item.id, userId)))
        return
      }

      const updated = { ...task, done: !task.done }
      await saveTodo(updated, userId)
      setTodos((current) => current.map((item) => (item.id === id ? updated : item)))
    },
    [todos, userId],
  )

  const removeTodo = useCallback(
    async (id: string) => {
      await deleteTodo(id, userId)
      setTodos((current) => current.filter((item) => item.id !== id))
    },
    [userId],
  )

  const sendFeedback = useCallback(
    async (input: {
      type: FeedbackType
      subject: string
      message: string
      rating: number | null
      programId: ProgramId | null
    }) => {
      const item: FeedbackItem = {
        ...input,
        id: `feedback-${userId}-${Date.now()}`,
        userId,
        userName: user?.name ?? 'Engineer',
        userEmail: user?.email ?? '',
        status: 'open',
        createdAt: new Date().toISOString(),
      }
      await submitFeedback(item)
      setFeedback((current) => [item, ...current])
      return item
    },
    [userId, user?.name, user?.email],
  )

  const setFeedbackStatus = useCallback(
    async (id: string, status: FeedbackStatus) => {
      await updateFeedbackStatus(id, status, userId, feedbackAdmin)
      setFeedback((current) => current.map((item) => (item.id === id ? { ...item, status } : item)))
    },
    [userId, feedbackAdmin],
  )

  const storeNote = useCallback(
    async (note: StudyNote) => {
      await saveNote(note, userId)
      setNotes((current) =>
        current.some((item) => item.id === note.id)
          ? current.map((item) => (item.id === note.id ? note : item))
          : [note, ...current],
      )
    },
    [userId],
  )

  const removeNote = useCallback(
    async (id: string) => {
      await deleteNote(id, userId)
      setNotes((current) => current.filter((item) => item.id !== id))
    },
    [userId],
  )

  const reorderNotes = useCallback(
    async (ids: string[]) => {
      await saveNoteOrder(ids, userId)
      setNotes((current) => {
        const map = new Map(current.map((item) => [item.id, item]))
        return ids
          .map((id, index) => {
            const note = map.get(id)
            return note ? { ...note, position: index } : null
          })
          .filter((item): item is StudyNote => item !== null)
      })
    },
    [userId],
  )

  const createEvent = useCallback(
    async (input: { title: string; date: string; time: string; description: string }) => {
      // Write locally and update state synchronously, before any network round-trip.
      const event = addEvent(input, userId)
      setEvents((current) => [...current, event])
      return event
    },
    [userId],
  )

  const editEvent = useCallback(
    async (event: CalendarEvent) => {
      setEvents((current) => current.map((item) => (item.id === event.id ? event : item)))
      await updateEvent(event, userId)
    },
    [userId],
  )

  const removeEvent = useCallback(
    async (id: string) => {
      setEvents((current) => current.filter((item) => item.id !== id))
      await deleteEvent(id, userId)
    },
    [userId],
  )

  const logStudySession = useCallback(
    (input: { date: string; durationSeconds: number; note: string }) => {
      const session = addStudySession(input, userId)
      setStudySessions((current) => [...current, session])
      return session
    },
    [userId],
  )

  const removeStudySession = useCallback(
    async (id: string) => {
      setStudySessions((current) => current.filter((item) => item.id !== id))
      await deleteStudySession(id, userId)
    },
    [userId],
  )

  const setStudyTargets = useCallback(
    (targets: WeeklyStudyTargets) => {
      setStudyTargetsState(targets)
      saveStudyTargets(targets, userId)
    },
    [userId],
  )

  const refreshCatalog = useCallback(async () => {
    setCatalog(await getCatalog(userId))
  }, [userId])

  const saveTextbook = useCallback(
    async (item: SourceTextbook) => {
      await saveSourceTextbook(item)
      setSourceTextbooks((current) =>
        [item, ...current.filter((row) => row.id !== item.id)].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        ),
      )
    },
    [],
  )

  const removeTextbook = useCallback(
    async (id: string) => {
      await deleteSourceTextbook(id, userId)
      setSourceTextbooks((current) => current.filter((row) => row.id !== id))
      setSelectedIds((current) => {
        const next = current.filter((selected) => selected !== id)
        setSelectedTextbookIds(userId, next)
        publishClientState(userId, 'selected-textbooks', next)
        return next
      })
    },
    [userId],
  )

  const chooseTextbooks = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids)
      setSelectedTextbookIds(userId, ids)
      publishClientState(userId, 'selected-textbooks', ids)
    },
    [userId],
  )

  const addGeneratedQuestions = useCallback(
    async (questions: Question[]) => {
      const result = await addQuestions(questions, userId)
      if (result.saved.length === 0) {
        // A duplicate may already exist in the authoritative bank even if the
        // current catalog was still loading when the preview was created.
        const refreshed = await getCatalog(userId)
        catalogRequestRef.current += 1
        setCatalog(refreshed)
        return result
      }
      // Invalidate an older catalog request before updating the in-memory bank.
      catalogRequestRef.current += 1
      setCatalog((current) => {
        const ids = new Set(current.questions.map((question) => question.id))
        return {
          ...current,
          questions: [...current.questions, ...result.saved.filter((question) => !ids.has(question.id))],
        }
      })

      // Re-read the authoritative sources after the local optimistic update.
      // This keeps the questionnaire count aligned with what survives a
      // refresh, whether the source is local storage or Supabase.
      const refreshed = await getCatalog(userId)
      catalogRequestRef.current += 1
      setCatalog(refreshed)
      return result
    },
    [userId],
  )

  const value = useMemo<AppContextValue>(() => {
    const activeReferences: TextbookReference[] = sourceTextbooks
      .filter((item) => selectedTextbookIds.includes(item.id) && item.referenceText.trim())
      .map((item) => ({
        title: item.title,
        author: item.author || undefined,
        edition: item.edition || undefined,
        referenceText: item.referenceText,
      }))
    const referencesForTarget = (
      programId: ProgramId,
      subjectId?: string | null,
      topicId?: string | null,
    ): TextbookReference[] => {
      const bookTopics = (item: SourceTextbook): string[] =>
        item.topicIds?.length ? item.topicIds : item.topicId ? [item.topicId] : []
      return sourceTextbooks
        .filter((item) => {
          if (!selectedTextbookIds.includes(item.id) || !item.referenceText.trim()) return false
          if (item.programId && item.programId !== programId) return false
          const topics = bookTopics(item)
          if (topics.length > 0) {
            // Multi-topic textbooks match any of their assigned topics across subjects.
            return !topicId || topics.includes(topicId)
          }
          if (item.subjectId && subjectId && item.subjectId !== subjectId) return false
          return true
        })
        .sort((a, b) => {
          const score = (item: SourceTextbook) =>
            bookTopics(item).length > 0 ? 3 : item.subjectId ? 2 : item.programId ? 1 : 0
          return score(b) - score(a)
        })
        .map((item) => ({
          title: item.title,
          author: item.author || undefined,
          edition: item.edition || undefined,
          referenceText: item.referenceText,
        }))
    }
    const defaultProgramId = settings.defaultProgramId
    const orderedCatalog: Catalog = defaultProgramId
      ? {
          ...catalog,
          programs: [
            ...catalog.programs.filter((item) => item.id === defaultProgramId),
            ...catalog.programs.filter((item) => item.id !== defaultProgramId),
          ],
        }
      : catalog
    const assignedProgram = user?.programId ?? null
    const isProgramAvailable = (id: ProgramId | string | undefined) =>
      isAdmin || !assignedProgram || id === assignedProgram
    const availablePrograms = orderedCatalog.programs.filter((item) => isProgramAvailable(item.id))

    const program = (id: ProgramId | string | undefined) =>
      catalog.programs.find((item) => item.id === id)
    const subject = (id: string | undefined) =>
      catalog.subjects.find((item) => item.id === id)
    const topic = (id: string | undefined) => catalog.topics.find((item) => item.id === id)
    const subjectsForProgram = (programId: ProgramId) =>
      catalog.subjects.filter((item) => item.programId === programId)
    const topicsForSubject = (subjectId: string) =>
      catalog.topics.filter((item) => item.subjectId === subjectId)
    const questionsForTopic = (topicId: string) =>
      catalog.questions.filter((item) => item.topicId === topicId)
    const questionsForProgram = (programId: ProgramId) =>
      catalog.questions.filter((item) => item.programId === programId)
    const flashcardsForProgram = (programId: ProgramId) =>
      catalog.flashcards.filter((item) => item.programId === programId)
    const attemptsForProgram = (programId: ProgramId) =>
      attempts.filter((item) => item.programId === programId)

    const topicMastery = (topicId: string): TopicMastery => {
      let answered = 0
      let correct = 0
      let count = 0
      let lastPracticed: string | null = null
      for (const attempt of attempts) {
        const relevant = attempt.answers.filter((answer) => {
          const question = catalog.questions.find((item) => item.id === answer.questionId)
          return question?.topicId === topicId
        })
        if (relevant.length === 0) continue
        count += 1
        answered += relevant.length
        correct += relevant.filter((answer) => answer.correct).length
        if (!lastPracticed || attempt.completedAt > lastPracticed) {
          lastPracticed = attempt.completedAt
        }
      }
      return {
        answered,
        correct,
        accuracy: percent(correct, answered),
        attempts: count,
        lastPracticed,
      }
    }

    const programMastery = (programId: ProgramId): ProgramMastery => {
      const programAttempts = attemptsForProgram(programId)
      const answered = programAttempts.reduce((sum, item) => sum + item.answers.length, 0)
      const correct = programAttempts.reduce(
        (sum, item) => sum + item.answers.filter((answer) => answer.correct).length,
        0,
      )
      const touched = new Set<string>()
      for (const attempt of programAttempts) {
        for (const answer of attempt.answers) {
          const question = catalog.questions.find((item) => item.id === answer.questionId)
          if (question) touched.add(question.topicId)
        }
      }
      const topicsTotal = catalog.topics.filter((item) => item.programId === programId).length
      return {
        answered,
        correct,
        accuracy: percent(correct, answered),
        topicsTouched: touched.size,
        topicsTotal,
        lastPracticed: programAttempts[0]?.completedAt ?? null,
      }
    }

    return {
      loading,
      catalog: orderedCatalog,
      availablePrograms,
      isProgramAvailable,
      isAdmin,
      isGuest,
      feedbackAdmin,
      attempts,
      loadingAttempts,
      examDates,
      todos,
      events,
      studySessions,
      studyTargets,
      feedback,
      notes,
      sourceTextbooks,
      selectedTextbookIds,
      activeReferences,
      referencesForTarget,
      saveSourceTextbook: saveTextbook,
      deleteSourceTextbook: removeTextbook,
      setSelectedTextbookIds: chooseTextbooks,
      settings,
      updateSettings,
      recordAttempt,
      clearProgress,
      addExamDate: createExamDate,
      removeExamDate,
      addTodo: createTodo,
      editTodo,
      toggleTodo,
      removeTodo,
      addEvent: createEvent,
      editEvent,
      removeEvent,
      logStudySession,
      removeStudySession,
      setStudyTargets,
      sendFeedback,
      setFeedbackStatus,
      storeNote,
      removeNote,
      reorderNotes,
      addQuestions: addGeneratedQuestions,
      addFlashcards: addGeneratedFlashcards,
      refreshCatalog,
      program,
      subject,
      topic,
      subjectsForProgram,
      topicsForSubject,
      questionsForTopic,
      questionsForProgram,
      flashcardsForProgram,
      attemptsForProgram,
      topicMastery,
      programMastery,
    }
  }, [
    loading,
    catalog,
    user?.programId,
    user?.isAdmin,
    user?.email,
    isAdmin,
    isGuest,
    feedbackAdmin,
    attempts,
    loadingAttempts,
    examDates,
    todos,
    events,
    studySessions,
    studyTargets,
    feedback,
    notes,
    sourceTextbooks,
    selectedTextbookIds,
    saveTextbook,
    removeTextbook,
    chooseTextbooks,
    settings,
    updateSettings,
    recordAttempt,
    clearProgress,
    createExamDate,
    removeExamDate,
    createTodo,
    editTodo,
    toggleTodo,
    removeTodo,
    createEvent,
    editEvent,
    removeEvent,
    logStudySession,
    removeStudySession,
    setStudyTargets,
    sendFeedback,
    setFeedbackStatus,
    storeNote,
    removeNote,
    reorderNotes,
    addGeneratedQuestions,
    addGeneratedFlashcards,
    refreshCatalog,
  ])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used inside AppProvider')
  return context
}
