import type { Difficulty, Flashcard, ProgramId, Question, TextbookReference } from './types'

export type { TextbookReference }

export interface GenerateRequest {
  programId: ProgramId
  subjectId: string
  topicId: string
  programName: string
  subjectName: string
  topicName: string
  count: number
  difficulty: 'mixed' | Difficulty
  /** Selected source textbooks used as additional reference material. */
  references?: TextbookReference[]
  /** Saved prompts supplied so the model can avoid proposing the same question. */
  existingPrompts?: string[]
}

/** Calls Studdi's own API route; the key stays on the server. */
export async function requestGeneratedQuestions(request: GenerateRequest): Promise<Question[]> {
  const response = await fetch('/api/generate-questions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })

  const data = (await response.json().catch(() => ({}))) as {
    questions?: Question[]
    error?: string
  }

  if (!response.ok) {
    throw new Error(data.error ?? `Request failed with status ${response.status}.`)
  }
  return data.questions ?? []
}

export interface GeneratedBlock {
  id: string
  type: 'text' | 'equation' | 'image'
  content: string
  caption?: string
}

export interface GeneratedSubtopic {
  title: string
  description?: string
  blocks: GeneratedBlock[]
}

export interface GeneratedSection {
  sectionTitle: string
  subtopics: GeneratedSubtopic[]
}

export interface GeneratedConcept extends GeneratedSubtopic {
  label?: string
  sectionTitle?: string
}

export interface GeneratedNote {
  sectionTitle?: string
  title: string
  blocks: GeneratedBlock[]
  concepts?: GeneratedConcept[]
  sections?: GeneratedSection[]
}

export async function requestGeneratedNote(input: {
  programName: string
  subjectName: string
  topicName: string
  questions: Array<{ prompt: string; explanation: string; source?: 'question-bank' | 'flashcard' }>
  existingNotes?: Array<{ title: string; label?: string; summary: string }>
  references?: TextbookReference[]
  light?: boolean
}): Promise<GeneratedNote> {
  async function call(light: boolean) {
    const response = await fetch('/api/generate-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, light }),
    })
    const data = (await response.json().catch(() => ({}))) as GeneratedNote & { error?: string }
    if (!response.ok) {
      throw Object.assign(new Error(data.error ?? `Request failed with status ${response.status}.`), {
        status: response.status,
      })
    }
    return data
  }

  try {
    return await call(false)
  } catch (error) {
    const status = (error as { status?: number } | null)?.status
    if (!input.light && (status === 502 || status === 503 || status === 504)) {
      // Retry once with a lighter request if the first generation hit a gateway timeout.
      return call(true)
    }
    throw error
  }
}

export interface TopicCandidate {
  id: string
  name: string
  subjectId: string
  subjectName: string
}

export interface PdfImportRequest extends Omit<GenerateRequest, 'references'> {
  fileName: string
  /** Base64-encoded PDF bytes, without the data-URL prefix. */
  fileData: string
  autoDetectTopic?: boolean
  topics?: TopicCandidate[]
}

export interface FlashcardTarget {
  id: string
  programId: ProgramId
  subjectId: string
  name: string
  programName: string
  subjectName: string
}

export async function requestGeneratedFlashcards(
  targets: FlashcardTarget[],
  perTopic: number,
  references?: TextbookReference[],
  existingFronts?: string[],
): Promise<Flashcard[]> {
  const response = await fetch('/api/generate-flashcards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targets, perTopic, references, existingFronts }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    flashcards?: Flashcard[]
    error?: string
  }
  if (!response.ok) {
    throw new Error(data.error ?? `Request failed with status ${response.status}.`)
  }
  return data.flashcards ?? []
}

export interface SolveQuestionRequest {
  prompt: string
  options: string[]
  programId: ProgramId
  programName: string
  subjectName: string
  topicName: string
}

export interface SolveResult {
  answerIndex: number
  explanation: string
  difficulty: Difficulty
}

export async function solveQuestionRequest(request: SolveQuestionRequest): Promise<SolveResult> {
  const response = await fetch('/api/solve-question', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  const data = (await response.json().catch(() => ({}))) as SolveResult & { error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? `Request failed with status ${response.status}.`)
  }
  return data
}

export async function importQuestionsFromPdf(
  request: PdfImportRequest,
  signal?: AbortSignal,
): Promise<Question[]> {
  const response = await fetch('/api/import-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })

  const data = (await response.json().catch(() => ({}))) as {
    questions?: Question[]
    error?: string
  }

  if (!response.ok) {
    throw new Error(data.error ?? `Request failed with status ${response.status}.`)
  }
  return data.questions ?? []
}

/** Uploads a textbook PDF to Supabase Storage; the digest endpoint then reads it server-side. */
export async function uploadTextbookPdf(fileName: string, fileData: string): Promise<{ id: string; path: string }> {
  const response = await fetch('/api/upload-textbook-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, fileData, mode: 'direct' }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    id?: string
    path?: string | { path?: string }
    error?: string
  }
  if (!response.ok) {
    throw new Error(data.error ?? `Could not store "${fileName}" (${response.status}).`)
  }
  const path = typeof data.path === 'string' ? data.path : (data.path?.path ?? '')
  if (!path) throw new Error(`Could not resolve storage path for "${fileName}".`)
  return { id: data.id ?? '', path }
}

/** Requests a signed upload URL so large PDFs can be stored directly in Supabase Storage. */
export async function requestSignedTextbookUpload(
  fileName: string,
): Promise<{ id: string; path: string; token: string; signedUrl: string }> {
  const response = await fetch('/api/upload-textbook-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, mode: 'signed' }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    id?: string
    path?: string
    token?: string
    signedUrl?: string
    error?: string
  }
  if (!response.ok || !data.path || !data.token) {
    throw new Error(data.error ?? `Could not prepare upload for "${fileName}" (${response.status}).`)
  }
  return {
    id: data.id ?? '',
    path: data.path,
    token: data.token,
    signedUrl: data.signedUrl ?? '',
  }
}

/** Requests a signed download URL so the browser can batch-digest a stored PDF without server OOM. */
export async function requestSignedTextbookDownload(filePath: string): Promise<string> {
  const response = await fetch('/api/upload-textbook-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath, mode: 'download' }),
  })
  const data = (await response.json().catch(() => ({}))) as { downloadUrl?: string; error?: string }
  if (!response.ok || !data.downloadUrl) {
    throw new Error(data.error ?? `Could not access the stored PDF (${response.status}).`)
  }
  return data.downloadUrl
}

/** Digests a single client-sliced page range of a textbook PDF. */
export async function digestTextbookBatch(
  input: { fileName: string; fileData: string; pageRange: string },
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch('/api/digest-textbook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
  const data = (await response.json().catch(() => ({}))) as { referenceText?: string; error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? `Could not read pages ${input.pageRange} (${response.status}).`)
  }
  return data.referenceText ?? ''
}

/** Fetches a stored textbook PDF by storage path and returns its reference digest. */
export async function digestStoredTextbook(filePath: string, fileName?: string): Promise<string> {
  const response = await fetch('/api/digest-textbook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath, fileName }),
  })
  const data = (await response.json().catch(() => ({}))) as { referenceText?: string; error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? `Could not read the stored textbook (${response.status}).`)
  }
  return data.referenceText ?? ''
}
