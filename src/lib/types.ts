/** Core domain types shared by the UI, the demo data layer and Supabase. */

export type ProgramId = 'ecele' | 'ectle' | 'cele' | 'mele' | 'reele'

export type Difficulty = 'easy' | 'medium' | 'hard'

/** Repeat rules for tasks; "none" means a single one-off task. */
export type TaskRepeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'

/** Weekday keys used for weekly task repetition choices. */
export type TaskRepeatDay = 'Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat'

export interface Program {
  id: ProgramId
  code: string
  name: string
  shortName: string
  description: string
  /** Tailwind-compatible accent colour key used for cards and charts. */
  accent: 'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose'
  /** Emoji glyph used as a lightweight, dependency-free icon. */
  glyph: string
}

export interface Subject {
  id: string
  programId: ProgramId
  name: string
  code: string
  description: string
  glyph: string
}

export interface Topic {
  id: string
  subjectId: string
  programId: ProgramId
  name: string
  description: string
}

export interface Question {
  id: string
  programId: ProgramId
  subjectId: string
  topicId: string
  prompt: string
  options: string[]
  answerIndex: number
  explanation: string
  difficulty: Difficulty
  /** Bundled, AI-generated or manually typed question. */
  source?: 'seed' | 'generated' | 'manual'
  generatedAt?: string
  /** Owner of a user-added question; seed questions have no owner. */
  userId?: string
}

export interface Flashcard {
  id: string
  programId: ProgramId
  subjectId: string
  topicId: string
  front: string
  back: string
  source?: 'seed' | 'generated' | 'manual'
  generatedAt?: string
  userId?: string
}

export interface Catalog {
  programs: Program[]
  subjects: Subject[]
  topics: Topic[]
  questions: Question[]
  flashcards: Flashcard[]
}

export interface AnswerRecord {
  questionId: string
  selectedIndex: number | null
  correct: boolean
  flagged: boolean
  /** Seconds spent on this question, used for the review breakdown. */
  timeSeconds: number
}

export type AttemptMode = 'practice' | 'mock'

export interface Attempt {
  id: string
  userId: string
  programId: ProgramId
  mode: AttemptMode
  topicId: string | null
  subjectId: string | null
  startedAt: string
  completedAt: string
  durationSeconds: number
  score: number
  total: number
  answers: AnswerRecord[]
}

export interface ExamDate {
  id: string
  programId: ProgramId
  /** Optional label, e.g. "March 2027 exam". */
  label: string
  /** Local date-time string, e.g. "2027-03-15T08:00". */
  date: string
  createdAt: string
}

export interface StudyTask {
  id: string
  title: string
  notes: string
  /** Local calendar date, "YYYY-MM-DD". */
  date: string
  /** Optional 24h time, "HH:mm". */
  time: string
  programId: ProgramId | null
  done: boolean
  /** Repeat rule; "none" means a single one-off task. */
  repeat: TaskRepeat
  /** Optional end date for repeating tasks. */
  endDate?: string | null
  /** Weekdays to repeat on when repeat is "weekly". */
  repeatDays?: TaskRepeatDay[]
  /** Links completed occurrences back to their repeating series master. */
  seriesId?: string | null
  createdAt: string
}

export type NoteBlockType = 'text' | 'equation' | 'image'

export interface NoteBlock {
  id: string
  type: NoteBlockType
  content: string
  caption?: string
  /** Subtopic heading inside a section card. */
  heading?: boolean
  /** Fixed display size (px) and alignment for image blocks. */
  imageWidth?: number
  imageHeight?: number
  imageAlign?: 'left' | 'center' | 'right'
  /** Structured notation with □ placeholders and the user's filled values. */
  formula?: { template: string; values: string[] }
}

export interface StudyNote {
  id: string
  userId: string
  programId: ProgramId
  subjectId: string
  topicId: string
  title: string
  blocks: NoteBlock[]
  /** Optional subtopic label used for organization and filtering. */
  label: string
  /** Hex colour corresponding to the label. */
  labelColor: string
  /** Drag-order position within a topic. */
  position: number
  verified: boolean
  source: 'generated' | 'manual'
  createdAt: string
}

export type FeedbackType = 'feedback' | 'bug' | 'review' | 'suggestion'
export type FeedbackStatus = 'open' | 'in-progress' | 'resolved'

export interface FeedbackItem {
  id: string
  userId: string
  userName: string
  userEmail: string
  type: FeedbackType
  subject: string
  message: string
  rating: number | null
  programId: ProgramId | null
  status: FeedbackStatus
  createdAt: string
}

export interface CalendarEvent {
  id: string
  userId: string
  title: string
  /** Local calendar date, "YYYY-MM-DD". */
  date: string
  /** Optional 24h time, "HH:mm". */
  time: string
  description: string
  createdAt: string
}

export interface StudySession {
  id: string
  userId: string
  /** Local calendar date, "YYYY-MM-DD". */
  date: string
  durationSeconds: number
  note: string
  createdAt: string
}

/** Target study minutes per weekday: 0 = Sunday … 6 = Saturday. */
export type WeeklyStudyTargets = Record<number, number>

export interface UserProfile {
  id: string
  email: string
  name: string
  isGuest: boolean
  /** Program chosen at signup. Null means no restriction (guests / admin). */
  programId?: ProgramId | null
  isAdmin?: boolean
}

/** User-owned textbook reference used to ground AI generation and note summaries. */
export interface SourceTextbook {
  id: string
  userId: string
  title: string
  author: string
  edition: string
  programId: ProgramId | null
  subjectId: string | null
  /** Primary topic (first entry of `topicIds`), kept for backward compatibility. */
  topicId: string | null
  /** All topics covered by this textbook (empty means all topics). */
  topicIds: string[]
  /** Compact outline, formulas, definitions or pasted excerpts (or a PDF digest). */
  referenceText: string
  /** Original uploaded file name, when created from a PDF/text file. */
  fileName?: string
  /** Supabase storage path for an uploaded PDF (digest is read server-side). */
  filePath?: string
  createdAt: string
}

/** Compact textbook payload sent to the AI endpoints as extra reference material. */
export interface TextbookReference {
  title: string
  author?: string
  edition?: string
  referenceText: string
}

export interface StudySettings {
  /** Program shown first and preselected across the app; null keeps catalog order. */
  defaultProgramId: ProgramId | null
  instantFeedback: boolean
  examMinutes: number
  theme: 'light' | 'dark'
  /** Display times as 24-hour instead of 12-hour. */
  timeFormat24: boolean
  /** Reminder preferences (browser notifications). */
  notifyTasks: boolean
  taskLeadMinutes: number
  notifyEvents: boolean
  eventLeadMinutes: number
  notifyDailyStudy: boolean
  dailyStudyTime: string
  notifyIdle: boolean
  idleMinutes: number
}

export const DEFAULT_SETTINGS: StudySettings = {
  defaultProgramId: null,
  instantFeedback: true,
  examMinutes: 30,
  theme: 'light',
  timeFormat24: false,
  notifyTasks: true,
  taskLeadMinutes: 30,
  notifyEvents: true,
  eventLeadMinutes: 60,
  notifyDailyStudy: true,
  dailyStudyTime: '06:00',
  notifyIdle: false,
  idleMinutes: 30,
}
