/**
 * Shared question-generation logic used by both the Vercel serverless functions
 * and the Vite dev middleware. Kept free of framework types so it runs in both.
 *
 * Model identifier is configured server-side; callers never see it.
 */
import type { Difficulty, Flashcard, ProgramId, Question } from '../src/lib/types.ts'
import { PDFDocument } from 'pdf-lib'
import { readTextbookPdf } from './storageAdmin.ts'

export const GEMINI_MODEL = 'gemini-3.6-flash'
export const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'] as const

class ModelOverloadedError extends Error {}
class ModelTimedOutError extends Error {}
const AGENT_BUSY_MESSAGE = 'Your agent is currently busy. Please try again later'

function isOverload(status: number, message: string): boolean {
  return (
    status === 429 ||
    status === 503 ||
    /high demand|overloaded|resource exhausted|capacity|too many requests|try again later|temporarily unavailable|rate limit/i.test(
      message,
    )
  )
}

async function callModel(
  model: string,
  parts: GeminiPart[],
  apiKey: string,
  responseSchema: Record<string, unknown>,
  maxOutputTokens: number,
  timeoutMs = 25_000,
): Promise<string> {
  let response: Response
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
            thinkingConfig: { thinkingLevel: 'LOW' },
            maxOutputTokens,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    )
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new ModelTimedOutError(`The AI service timed out on ${model}.`)
    }
    throw error
  }

  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const message =
      (raw.error as { message?: string } | undefined)?.message ??
      `The AI service returned HTTP ${response.status}.`
    if (isOverload(response.status, message)) throw new ModelOverloadedError(message)
    throw new Error(message)
  }

  const candidates = raw.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined
  const text = candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
  if (!text) throw new Error('The AI service returned an empty response. Please try again.')
  return text
}

/** Tries 3.6 Flash first, then the cheaper lite models if Google is overloaded. */
async function requestWithFallback<T>(
  parts: GeminiPart[],
  apiKey: string,
  schema: Record<string, unknown>,
  maxOutputTokens: number,
  parse: (text: string) => T,
  options?: { timeoutMs?: number; totalDeadlineMs?: number; models?: readonly string[] },
): Promise<T> {
  const models: readonly string[] = options?.models ?? [GEMINI_MODEL, ...FALLBACK_MODELS]
  const timeoutMs = options?.timeoutMs ?? 25_000
  const deadline = Date.now() + (options?.totalDeadlineMs ?? timeoutMs * models.length)
  let lastError: unknown
  for (let index = 0; index < models.length; index += 1) {
    const remaining = deadline - Date.now()
    if (remaining < 1500) break
    const model = models[index]
    try {
      return parse(await callModel(model, parts, apiKey, schema, maxOutputTokens, Math.min(timeoutMs, remaining)))
    } catch (error) {
      lastError = error
      const retryable = error instanceof ModelOverloadedError || error instanceof ModelTimedOutError
      if (!retryable) throw error
      if (index === models.length - 1) throw new Error(AGENT_BUSY_MESSAGE)
      console.warn('[Studdi] The study assistant is switching to a backup model after a temporary availability issue.')
    }
  }
  if (lastError instanceof ModelOverloadedError || lastError instanceof ModelTimedOutError) {
    throw new Error(AGENT_BUSY_MESSAGE)
  }
  throw lastError instanceof Error ? lastError : new Error('The study assistant could not complete that task. Please try again.')
}

export interface TopicCandidate {
  id: string
  name: string
  subjectId: string
  subjectName: string
}

export interface TextbookReference {
  title?: string
  author?: string
  edition?: string
  referenceText?: string
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'what',
  'when', 'where', 'which', 'their', 'there', 'have', 'been', 'will', 'does',
  'using', 'over', 'under', 'also', 'more', 'most', 'some', 'such', 'than',
])

function extractKeywords(text: string): string[] {
  return [...new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !STOPWORDS.has(token)),
  )]
}

/**
 * Selects the most relevant sections of a large textbook digest for the active
 * topic so chapters deep inside a 200 MB PDF still ground the 70% reference.
 */
function selectRelevantExcerpt(referenceText: string, queryText: string | undefined, maxChars: number): string {
  if (referenceText.length <= maxChars) return referenceText
  const lines = referenceText.split('\n').map((line) => line.trim()).filter(Boolean)
  const chunks: Array<{ index: number; text: string }> = []
  let current = ''
  for (const line of lines) {
    if (current && current.length + line.length + 1 > 600) {
      chunks.push({ index: chunks.length, text: current })
      current = line
    } else {
      current = current ? `${current}\n${line}` : line
    }
  }
  if (current) chunks.push({ index: chunks.length, text: current })
  if (chunks.length <= 1) return referenceText.slice(0, maxChars)

  const keywords = extractKeywords(queryText ?? '')
  const scored = chunks.map((chunk) => {
    // Strip `[p.START-END]` page markers before keyword scoring so numbers don't bias results.
    const lower = chunk.text.replace(/^\[p\.\d+(?:-\d+)?\]\s*/gm, '').toLowerCase()
    let score = 0
    for (const kw of keywords) {
      if (lower.includes(kw)) score += kw.length >= 6 ? 3 : 2
    }
    return { ...chunk, score }
  })

  const hasMatches = scored.some((chunk) => chunk.score > 0)
  const ordered = hasMatches
    ? [...scored].sort((a, b) => b.score - a.score || a.index - b.index)
    : (() => {
        // No keyword matches: spread evenly across the entire textbook instead of only Chapter 1.
        const step = Math.max(1, Math.floor(chunks.length / Math.max(1, Math.floor(maxChars / 600))))
        const picks: typeof scored = []
        for (let i = 0; i < chunks.length; i += step) picks.push(scored[i])
        for (let i = 0; i < chunks.length; i += 1) {
          if (i % step !== 0) picks.push(scored[i])
        }
        return picks
      })()

  const chosen: typeof scored = []
  let used = 0
  for (const chunk of ordered) {
    const cost = chunk.text.length + (chosen.length > 0 ? 1 : 0)
    if (used + cost > maxChars) continue
    chosen.push(chunk)
    used += cost
  }
  if (chosen.length === 0) return referenceText.slice(0, maxChars)
  return chosen
    .sort((a, b) => a.index - b.index)
    .map((chunk) => chunk.text)
    .join('\n')
}

/** Cap textbook material so prompts stay within serverless latency limits. */
export function sanitizeReferences(
  input: unknown,
  maxChars = 12_000,
  queryText?: string,
): TextbookReference[] {
  if (!Array.isArray(input)) return []
  const result: TextbookReference[] = []
  let remaining = maxChars
  for (const item of input.slice(0, 6)) {
    if (remaining <= 0 || !item || typeof item !== 'object') break
    const raw = item as Record<string, unknown>
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 160) : ''
    const author = typeof raw.author === 'string' ? raw.author.trim().slice(0, 120) : ''
    const edition = typeof raw.edition === 'string' ? raw.edition.trim().slice(0, 80) : ''
    const referenceText = typeof raw.referenceText === 'string' ? raw.referenceText.trim() : ''
    if (!title && !referenceText) continue
    const allowed = Math.min(remaining, 8000)
    const excerpt = selectRelevantExcerpt(referenceText, queryText, allowed)
    if (!excerpt && !title) continue
    remaining -= excerpt.length
    result.push({ title: title || 'Reference', author, edition, referenceText: excerpt })
  }
  return result
}

/** Prompt section that grounds generated content in the user's selected textbooks. */
function referenceGuidance(
  references: TextbookReference[] | undefined,
  maxChars = 12_000,
  queryText?: string,
): string[] {
  const clean = sanitizeReferences(references, maxChars, queryText)
  if (clean.length === 0) return []
  return [
    '',
    'USER-SELECTED SOURCE TEXTBOOK REFERENCES — treat these as authoritative supporting material for this exam:',
    ...clean.map((item, index) => {
      const label = [item.title, item.author, item.edition].filter(Boolean).join(', ')
      return `${index + 1}. ${label}: ${item.referenceText || '(bibliographic reference only — use to orient emphasis, do not invent quotations)'}`
    }),
    'Use their terminology, notation, definitions, formulas and topic emphasis wherever relevant, alongside the required board-exam content mix. Transform the material into original questions/notes — do not copy long passages verbatim or cite page numbers.',
  ]
}

export interface GenerateQuestionsInput {
  programId: ProgramId
  subjectId: string
  topicId: string
  programName: string
  subjectName: string
  topicName: string
  count: number
  difficulty: 'mixed' | Difficulty
  /** When importing a mixed PDF, let the AI pick the topic per question. */
  autoDetectTopic?: boolean
  topics?: TopicCandidate[]
  /** Selected source textbooks used as extra references. */
  references?: TextbookReference[]
  /** Saved prompts used to prevent cross-run duplicate generation. */
  existingPrompts?: string[]
}

interface GeminiQuestion {
  prompt?: unknown
  options?: unknown
  answerIndex?: unknown
  explanation?: unknown
  difficulty?: unknown
  topicId?: unknown
}

type GeminiPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } }

const responseSchema = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          prompt: { type: 'STRING' },
          options: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            minItems: 4,
            maxItems: 4,
          },
          answerIndex: { type: 'INTEGER' },
          explanation: { type: 'STRING' },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
          topicId: { type: 'STRING' },
        },
        required: ['prompt', 'options', 'answerIndex', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
}

const MATH_FORMAT_RULES = [
  '- Write all mathematics in plain Unicode text. NEVER use LaTeX, dollar signs, backslashes, \\frac, \\sqrt, ^{}, _{} or Markdown math delimiters.',
  '- Use Unicode symbols and super/subscripts where possible: ² ³ ⁴ ⁿ ₀ ₁ ₂ ₙ × ÷ √ ≈ ≠ ≤ ≥ ± Ω μ φ Δ Σ ∫ π θ λ ρ °.',
  '- Write formulas inline and readably: "I = V / R", "Vrms = Vp / √2", "P = I²R", "Ns = 120f / P", "Q = CiA", "√(a² + b²)".',
  '- Convert code-style exponents to superscripts (x², eᵏˣ) and fractions to "a / b". Never leave raw caret, brace or backslash notation in the question or solution.',
]

/** Formal scientific notation rules for generated study-note equations. */
const NOTE_MATH_RULES = [
  '- Write like a rigorous mathematics textbook: formal, exact, concise notation with NO redundant parentheses. Only use parentheses where grouping changes the order of operations.',
  '- Write each equation in plain Unicode text with BRACED subscripts/superscripts so the whole index is formatted: "V_{final}", "V_{c}(t)", "I_{C}", "R_{load}", "X_{2}", "e^{−t/τ}". NEVER write "V_final", "Vfinal" or "V_f inal".',
  '- Write fractions as "numerator/denominator" with NO parentheses around simple terms: "I = V/R", "V_{L} = L × di/dt", "τ = R_{th}C". Use parentheses ONLY when a numerator or denominator contains a sum, e.g. "(R_{1}R_{2})/(R_{1} + R_{2})". NEVER write "(V)/(R)", "(di)/(dt)" or "L × (di/dt)". Fractions are rendered as upright stacked fractions automatically.',
  '- NEVER wrap a single variable or powered variable in parentheses: write "P = I²R", "V = IR" or "E = ½CV²", NOT "P = (I²)R" or "V = (I)R". Parentheses are only for grouping sums/differences or function arguments like "V_{c}(t)".',
  '- NEVER chain multiple equations with "=" inside one equation block. Each "equation" block must hold exactly ONE formal, complete equation (e.g. one block for "τ = R_{th}C" and a separate block for "V_{c}(t) = V_{final}(1 − e^{−t/τ})").',
  '- Use formal Unicode operators × ÷ − ≈ ≤ ≥ ± √ Ω μ φ Δ Σ ∫ π θ λ ρ and NEVER LaTeX backslashes, dollar signs or Markdown math delimiters.',
  '- Keep "sectionTitle" short (2–4 words) and each subtopic "title" short (1–3 words) and light.',
]

/** Reference formula networks that demonstrate the required depth of equivalence and cross-linking. */
const NOTE_FORMULA_FAMILIES = [
  'MODEL THE COMPLETE FORMULA NETWORK, NOT ISOLATED EQUATIONS. When a topic touches power, energy or any other key relation, build its whole family by substitution, inversion and rearrangement — each equation as its OWN block:',
  'Example — DC Ohm / power / energy / loss network: "V = IR", "I = V/R", "R = V/I"; "P = VI", "P = I²R" (substitute V = IR), "P = V²/R" (substitute I = V/R); "W = Pt", "W = VIt", "W = I²Rt", "W = V²t/R"; "P_{loss} = I²R", "V_{drop} = IR", "η = P_{out}/P_{in}", "R_{L} = R_{th}" and "P_{max} = V_{th}²/(4R_{th})" for maximum power transfer.',
  'Example — AC power / impedance network: "X_{L} = 2πfL", "X_{C} = 1/(2πfC)", "|Z| = √(R² + (X_{L} − X_{C})²)", "I = V/|Z|", "pf = cosφ = R/|Z|", "P = VIcosφ", "Q = VIsinφ", "S = VI", "S = √(P² + Q²)", "V_{rms} = V_{peak}/√2", "I_{rms} = I_{peak}/√2".',
  'Example — resonance / transient / storage network: "f_{0} = 1/(2π√(LC))", "ω_{0} = 1/√(LC)", "X_{L} = X_{C}" at resonance, "BW = f_{0}/Q", "τ_{RC} = RC", "τ_{RL} = L/R", "E_{C} = ½CV²", "E_{C} = Q²/(2C)", "E_{L} = ½LI²", "V_{c}(t) = V_{final}(1 − e^{−t/τ})".',
  'Example — general mechanics / fluids / thermal power network: "P = W/t", "P = Fv", "P = Tω", "η = W_{out}/W_{in}", "σ = F/A", "ε = δ/L", "E = σ/ε", "Q = mcΔT", "A_{1}v_{1} = A_{2}v_{2}", "P + ½ρv² + ρgh = constant".',
  'These are patterns of thoroughness, NOT a list to copy verbatim. Always derive the analogous equivalent, reciprocal, limiting and application-specific forms for the ACTUAL topic and discipline at hand.',
]

/** High-yield, dynamic note-taking guidance: full families of equivalent relations, not isolated formulas. */
const NOTE_CONTENT_RULES = [
  '- Act as a wiser, resourceful board examiner: for every subtopic, map the underlying principle, its whole family of equivalent equations, the conditions under which each form is valid, units, and common exam traps.',
  '- SUBSTITUTION AND INVERSION ARE MANDATORY: whenever a relation can be rearranged for another unknown, or two relations can be combined to eliminate a variable, emit the resulting equation as an ADDITIONAL "equation" block. Never stop at the textbook definition alone. For power-related subtopics always include the full P, W, energy, loss, efficiency and load forms relevant to the topic (e.g. P = VI, P = I²R, P = V²/R, W = Pt, W = VIt, W = I²Rt, W = V²t/R, P_{loss} = I²R, η = P_{out}/P_{in}) — not just one.',
  '- Give each equivalent equation its OWN "equation" block with a compact caption naming what is given or when that form is fastest, e.g. "given V and I", "given I and R — series", "given V and R — parallel", "from V = IR and P = VI". NEVER chain multiple "=" expressions in one block.',
  '- Connect related formulas and concepts: include defining identities, unit conversions (e.g. 1 hp = 746 W, 1 kWh = 3.6 × 10⁶ J), RMS/peak links, series/parallel reductions, maximum/minimum conditions, ideal vs practical limits, and short cross-references to adjacent concepts when they help solve exam problems.',
  '- Make notes dynamic and comparison-ready: contrast related cases in a short "text" block (e.g. series vs parallel, DC vs AC, ideal vs real, motor vs generator) and use "image" blocks only for a diagram that truly clarifies the idea.',
  '- Captions must be compact and high-signal: one variable meaning with its unit, condition, or applicability note per line; never repeat the formula itself.',
  '- Favour dense, correct, exam-ready notes over long prose. Every block should help the engineer solve a problem faster.',
]

/** Split comma-separated "symbol = meaning" caption lists into one statement per line. */
function normalizeCaptionLines(text: string): string {
  const unescaped = text.replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
  const segments: string[] = []
  let depth = 0
  let current = ''
  for (let index = 0; index < unescaped.length; index += 1) {
    const ch = unescaped[index]
    if (ch === '(' || ch === '{') depth += 1
    else if (ch === ')' || ch === '}') depth = Math.max(0, depth - 1)
    if ((ch === ',' || ch === ';') && depth === 0) {
      const rest = unescaped.slice(index + 1).trimStart()
      if (/^(?:where\s+)?[A-Za-zα-ωΑ-Ω][A-Za-z0-9_{}^]*\s*=/.test(rest)) {
        segments.push(current)
        current = ''
        continue
      }
    }
    current += ch
  }
  segments.push(current)
  return segments
    .flatMap((segment) => segment.split('\n'))
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * Uniqueness rules shared by every Gemini generation prompt (flashcards,
 * questions, PDF extraction and study notes): the model must be conscious
 * about not committing duplicate items.
 */
const UNIQUENESS_RULES = [
  '- Never commit duplicates: each output item must be unique.',
  '- Do not emit two items that cover the same idea (same or equivalent front/back, same question, same options, same equation or concept).',
  '- If the same idea already appears in the source material or input questions, express it only once and do not repeat it in another item.',
]

function savedQuestionsGuidance(prompts: string[] | undefined): string[] {
  const clean = (prompts ?? [])
    .filter((prompt): prompt is string => typeof prompt === 'string')
    .map((prompt) => prompt.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, 150)
  if (clean.length === 0) return []
  return [
    '',
    'SAVED QUESTION BANK — do not generate a question that is the same as, or substantively equivalent to, any prompt below:',
    ...clean.map((prompt, index) => `${index + 1}. ${prompt.slice(0, 220)}`),
  ]
}

function savedFlashcardsGuidance(fronts: string[] | undefined): string[] {
  const clean = (fronts ?? [])
    .filter((front): front is string => typeof front === 'string')
    .map((front) => front.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, 150)
  if (clean.length === 0) return []
  return [
    '',
    'SAVED FLASHCARD FRONTS — do not generate a card that asks the same or substantively equivalent concept:',
    ...clean.map((front, index) => `${index + 1}. ${front.slice(0, 220)}`),
  ]
}

function programDiscipline(programId: ProgramId): string {
  const disciplines: Record<ProgramId, string> = {
    ecele: 'Electronics and Communications Engineering (ECE)',
    ectle: 'Electronics Technician (ET) practice',
    cele: 'Civil Engineering (CE)',
    mele: 'Mechanical Engineering (ME)',
    reele: 'Electrical Engineering (EE)',
  }
  return disciplines[programId] ?? 'the licensed engineering profession'
}

/**
 * Shared persona and domain grounding. Keeps generated content tied to the
 * actual PRC board exam instead of drifting into generic textbook material.
 */
function examinerGuidance(
  programId: ProgramId,
  programName: string,
  subjectName: string,
  topicName: string,
): string[] {
  const discipline = programDiscipline(programId)
  const subject = subjectName.toLowerCase()

  const lines = [
    'You are a Philippine PRC board examiner writing material for this specific licensure exam. Think like an examiner who sets the actual board exam — not a generic textbook author.',
    `Exam: ${programName} (${programId.toUpperCase()}) — ${discipline}.`,
    `Subject: ${subjectName}. Topic: ${topicName}.`,
    'Ground most content in this exam and discipline; general engineering board-exam questions are allowed only in the proportion stated below.',
  ]

  if (subject.includes('math')) {
    lines.push(
      `This is a mathematics subject, but frame the program-related problems in ${discipline} settings: circuits, signals, structures, machines, fluids, power systems or control systems as appropriate.`,
      'Use board-exam-style advanced engineering mathematics — differential equations, Laplace and Fourier transforms, complex variables, vector calculus and engineering data analysis — applied to that discipline.',
      'Example: instead of a bare "solve dy/dx + 2y = 0", ask about the natural response of a circuit or a damped mechanical system governed by that equation.',
      ...MATH_FORMAT_RULES,
    )
  } else if (programId === 'ectle') {
    lines.push(
      'Keep everything at the Electronics Technician level: practical equipment, components, test instruments, maintenance and repair, and the Philippine Electronics Code, Philippine Electrical Code and RA 9292.',
      ...MATH_FORMAT_RULES,
    )
  } else {
    lines.push(
      `Ground content in ${discipline} practice: its core subjects, codes, professional ethics and workplace situations.`,
      ...MATH_FORMAT_RULES,
    )
  }

  if (subject.includes('general') || subject.includes('geas')) {
    lines.push(
      'For GEAS-style subjects, tie chemistry, physics, engineering economics, management and ethics questions to electronics engineering workplace situations and professional practice.',
    )
  }

  return lines
}

function buildPrompt(input: GenerateQuestionsInput): string {
  const difficultyInstruction =
    input.difficulty === 'mixed'
      ? 'Use a natural mix of easy, medium and hard items, with most at medium difficulty.'
      : `Make every question ${input.difficulty} difficulty.`
  const hasReferences = sanitizeReferences(input.references).length > 0
  const sourceCount = Math.round(input.count * 0.7)
  const aiCount = Math.max(0, input.count - sourceCount)
  const contentMix = hasReferences
    ? `CONTENT MIX (70/30 SOURCE RATIO): exactly ${sourceCount} of the ${input.count} questions (70%) must be grounded directly in the USER-SELECTED SOURCE TEXTBOOK REFERENCES above (their definitions, principles, formulas, problem styles and terminology), and the remaining ${aiCount} question(s) (30%) must be newly AI-generated board-exam questions on complementary principles, calculations and reasoning. Within the AI-generated portion, favour ${programDiscipline(input.programId)}. Never label which questions came from where.`
    : `CONTENT MIX: about 60% of the questions must be grounded in ${programDiscipline(input.programId)} (real devices, systems, codes, calculations and scenarios from that field), and about 40% must be general board-exam style questions on core engineering principles, reasoning, data analysis and professional practice. Round to the nearest whole question; if only one question is requested, make it program-related. Do not label which is which.`

  return [
    ...examinerGuidance(input.programId, input.programName, input.subjectName, input.topicName),
    ...referenceGuidance(input.references, 12_000, `${input.subjectName} ${input.topicName}`),
    ...savedQuestionsGuidance(input.existingPrompts),
    '',
    `Write exactly ${input.count} original multiple-choice questions on the topic below.`,
    '',
    contentMix,
    '',
    'Requirements for every question:',
    '- Four plausible options, with exactly one unambiguously correct answer.',
    '- Present the correct option at a varied index; do not always put it in the same position.',
    '- Options must be similar in length and style; no "all of the above" or obvious giveaways.',
    '- Test real engineering understanding: use short calculations, standards, concepts or realistic scenarios where appropriate.',
    '- Provide a concise solution/explanation that shows the reasoning, formula or principle behind the correct answer.',
    '- Do not repeat questions from other topics and do not number the questions yourself.',
    `- ${difficultyInstruction}`,
    ...UNIQUENESS_RULES,
    '',
    'Return ONLY a JSON object matching the provided response schema.',
  ].join('\n')
}

function buildExtractPrompt(input: GenerateQuestionsInput, fileName: string): string {
  const candidates = (input.topics ?? []).slice(0, 100)
  const classifyInstruction = input.autoDetectTopic && candidates.length > 0
    ? [
        '',
        'The PDF questions may be in random order and cover different topics. For EACH question, choose exactly one topicId from this list:',
        ...candidates.map((item) => `- ${item.id} = ${item.name} (subject: ${item.subjectName})`),
        '',
        'Use the topicId field for your choice. Pick the single best match based on what the question actually tests — do not put every question in the same topic.',
      ]
    : ['', `Topic for all questions: ${input.topicName}`]

  return [
    ...examinerGuidance(input.programId, input.programName, input.subjectName, input.topicName),
    '',
    'You are extracting questions from a questionnaire PDF for this board exam. Preserve the source wording, but classify and tag everything against the exam above — never against an unrelated discipline. Do not introduce material from any other source textbook.',
    '',
    `Source file: ${fileName}`,
    'The question bank may already contain some questions from this source. Still extract every distinct question present in this PDF; the app will filter questions that are already saved before showing them for review.',
    ...classifyInstruction,
    '',
    'Requirements:',
    '- Extract EVERY distinct multiple-choice question present in the PDF, including any that appear in a separate answer-key section.',
    '- Extract each distinct question exactly once — never extract the same question twice, even if it appears on several pages or in more than one place.',
    '- Each question must have exactly four options and exactly one correct answer.',
    '- Determine the correct answer from the PDF answer key when one is provided; otherwise work the problem out yourself.',
    '- If the PDF includes a rationale or solution, include it. Otherwise write a concise solution showing the key reasoning or formula.',
    '- Ignore headers, page numbers, instructions, tables of contents and answer-key lines that are not actual questions.',
    '- Keep the original wording as closely as possible; do not invent questions that are not in the document.',
    '- Set difficulty to easy, medium or hard based on the question.',
    '- Return at most 100 questions from this portion of the PDF.',
    ...UNIQUENESS_RULES,
    '',
    'Return ONLY a JSON object matching the provided response schema.',
  ].join('\n')
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim()
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return match ? match[1] : trimmed
}

function normaliseDifficulty(value: unknown): Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard' ? value : 'medium'
}

function toQuestion(
  item: GeminiQuestion,
  input: GenerateQuestionsInput,
  candidates: TopicCandidate[] = [],
  fallbackTopicId = input.topicId,
): Question | null {
  const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : ''
  const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : ''
  const options = Array.isArray(item.options)
    ? item.options.filter((option): option is string => typeof option === 'string').map((option) => option.trim())
    : []
  const answerIndex = typeof item.answerIndex === 'number' ? Math.floor(item.answerIndex) : -1

  if (!prompt || !explanation || options.length !== 4 || options.some((option) => !option)) return null
  if (answerIndex < 0 || answerIndex > 3) return null

  const detected = typeof item.topicId === 'string' ? item.topicId.trim() : ''
  const chosen =
    candidates.find((candidate) => candidate.id === detected) ??
    candidates.find((candidate) => candidate.id === fallbackTopicId)
  const topicId = chosen?.id ?? fallbackTopicId
  const subjectId = chosen?.subjectId ?? input.subjectId

  return {
    id: `gen-${topicId}-${crypto.randomUUID()}`,
    programId: input.programId,
    subjectId,
    topicId,
    prompt,
    options,
    answerIndex,
    explanation,
    difficulty: normaliseDifficulty(item.difficulty),
    source: 'generated',
    generatedAt: new Date().toISOString(),
  }
}

async function callGemini(
  parts: GeminiPart[],
  apiKey: string,
  input: GenerateQuestionsInput,
  maxCount?: number,
): Promise<Question[]> {
  return requestWithFallback(parts, apiKey, responseSchema, 65536, (text) => {
    let parsed: { questions?: GeminiQuestion[] }
    try {
      parsed = JSON.parse(stripCodeFence(text)) as { questions?: GeminiQuestion[] }
    } catch {
      throw new Error('The AI service returned a response that could not be parsed. Please try again.')
    }

    const topicCandidates = input.autoDetectTopic ? (input.topics ?? []).slice(0, 100) : []
    const fallbackTopicId = input.topicId || topicCandidates[0]?.id || ''
    const items = Array.isArray(parsed.questions) ? parsed.questions : []
    const questions = items
      .map((item) => toQuestion(item, input, topicCandidates, fallbackTopicId))
      .filter((item): item is Question => item !== null)

    const limited = maxCount === undefined ? questions : questions.slice(0, maxCount)
    if (limited.length === 0) {
      throw new Error('No valid questions were found. Please try again.')
    }
    return limited
  })
}

/** Keeps only usable topic candidates supplied by the client. */
export function sanitizeTopics(value: unknown): TopicCandidate[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' &&
      typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.subjectId === 'string' && typeof item.subjectName === 'string')
    .slice(0, 100)
    .map((item) => ({
      id: item.id as string,
      name: item.name as string,
      subjectId: item.subjectId as string,
      subjectName: item.subjectName as string,
    }))
}

/** Generates fresh questions from a topic description. */
export async function generateQuestions(
  input: GenerateQuestionsInput,
  apiKey: string,
): Promise<Question[]> {
  const count = Math.min(100, Math.max(1, Math.floor(Number(input.count) || 10)))
  return callGemini([{ text: buildPrompt({ ...input, count }) }], apiKey, input, count)
}

export interface FlashcardTarget {
  id: string
  programId: ProgramId
  subjectId: string
  name: string
  programName: string
  subjectName: string
}

export interface FlashcardGenerateInput {
  targets: FlashcardTarget[]
  perTopic: number
  references?: TextbookReference[]
  existingFronts?: string[]
}

const flashcardSchema = {
  type: 'OBJECT',
  properties: {
    flashcards: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          front: { type: 'STRING' },
          back: { type: 'STRING' },
        },
        required: ['front', 'back'],
      },
    },
  },
  required: ['flashcards'],
}

/** Creates purely conceptual flashcards, not calculation drills. */
export async function generateFlashcards(
  input: FlashcardGenerateInput,
  apiKey: string,
): Promise<Flashcard[]> {
  input = {
    ...input,
    perTopic: Math.min(10, Math.max(1, Math.floor(Number(input.perTopic) || 10))),
  }
  const instructions = input.targets.map((target, index) =>
    `${index + 1}. Program: ${target.programName}; Subject: ${target.subjectName}; Topic: ${target.name} (topicId: ${target.id}) — create ${input.perTopic} cards.`,
  )

  const guidance = [
    ...new Set(
      input.targets.flatMap((target) =>
        examinerGuidance(target.programId, target.programName, target.subjectName, target.name),
      ),
    ),
  ]

  const hasRefs = sanitizeReferences(input.references).length > 0
  const sourceCardCount = Math.round(input.perTopic * 0.7)
  const aiCardCount = Math.max(0, input.perTopic - sourceCardCount)

  const prompt = [
    ...guidance,
    ...referenceGuidance(
      input.references,
      12_000,
      input.targets.map((target) => `${target.subjectName} ${target.name}`).join(' '),
    ),
    ...savedFlashcardsGuidance(input.existingFronts),
    '',
    'Think like that board examiner when choosing what is worth memorising for the exam.',
    ...(hasRefs
      ? [
          '',
          `SOURCE MIX (70/30 RATIO): for each topic requesting ${input.perTopic} concept cards, exactly ${sourceCardCount} card(s) (70%) must be grounded directly in the USER-SELECTED SOURCE TEXTBOOK REFERENCES above (their definitions, laws, classifications, terminology and conceptual distinctions), and the remaining ${aiCardCount} card(s) (30%) must be newly AI-generated complementary board-exam concept questions. Never label which cards came from where.`,
        ]
      : []),
    '',
    'IMPORTANT: Cards must be purely CONCEPTUAL. Write concept-check questions and the concepts themselves as found in standard textbooks and review books. Never write numerical problems, calculations, or "solve for X" items. Do not ask the learner to compute anything.',
    'For a mathematics subject, ask conceptually how an engineering-math tool is used in electronics engineering — for example "What does a Laplace transform let an engineer analyze?" — never a computation.',
    '',
    'Good fronts: "What does the Nyquist sampling theorem state?", "What is the purpose of a Zener diode?", "Which principle explains why a conductor has low resistivity?"',
    'Good backs: one concise textbook concept, definition, rule, code provision or principle — with no numbers to calculate.',
    '',
    'Create cards for each of these topics:',
    ...instructions,
    '',
    ...UNIQUENESS_RULES,
    'Set topicId to the exact topicId shown for each topic.',
    'Return ONLY a JSON object matching the response schema. No extra commentary.',
  ].join('\n')

  return requestWithFallback([{ text: prompt }], apiKey, flashcardSchema, 16384, (text) => {
  let parsed: { flashcards?: Array<{ front?: unknown; back?: unknown; topicId?: unknown }> }
  try {
    parsed = JSON.parse(stripCodeFence(text)) as typeof parsed
  } catch {
    throw new Error('The AI service returned a response that could not be parsed. Please try again.')
  }

  const cards: Flashcard[] = []
  for (const item of parsed.flashcards ?? []) {
    const front = typeof item.front === 'string' ? item.front.trim() : ''
    const back = typeof item.back === 'string' ? item.back.trim() : ''
    const requested = typeof item.topicId === 'string' ? item.topicId : ''
    const target = input.targets.find((candidate) => candidate.id === requested)
    const fallback = input.targets.find((candidate) =>
      cards.filter((card) => card.topicId === candidate.id).length < input.perTopic,
    ) ?? input.targets[0]
    const chosen = target ?? fallback
    if (!front || !back || !chosen) continue
    cards.push({
      id: `gen-card-${chosen.id}-${crypto.randomUUID()}`,
      programId: chosen.programId,
      subjectId: chosen.subjectId,
      topicId: chosen.id,
      front,
      back,
      source: 'generated',
      generatedAt: new Date().toISOString(),
    })
  }

  if (cards.length === 0) throw new Error('No valid flashcards were generated. Please try again.')
  return cards
  })
}

/** Solves a manually entered multiple-choice question. */
export interface SolveQuestionInput {
  prompt: string
  options: string[]
  programId: ProgramId
  programName: string
  subjectName: string
  topicName: string
}

export interface SolvedQuestion {
  answerIndex: number
  explanation: string
  difficulty: Difficulty
}

const solveSchema = {
  type: 'OBJECT',
  properties: {
    answerIndex: { type: 'INTEGER' },
    explanation: { type: 'STRING' },
    difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
  },
  required: ['answerIndex', 'explanation', 'difficulty'],
}

export async function solveQuestion(
  input: SolveQuestionInput,
  apiKey: string,
): Promise<SolvedQuestion> {
  const prompt = [
    ...examinerGuidance(input.programId, input.programName, input.subjectName, input.topicName),
    '',
    'Determine the single correct answer to this multiple-choice question and write a concise solution from the perspective of that board examiner.',
    '',
    'Question:',
    input.prompt,
    '',
    'Options:',
    ...input.options.map((option, index) => `${String.fromCharCode(65 + index)}. ${option}`),
    '',
    'The answerIndex must be the zero-based index of the correct option. The explanation should show the reasoning, formula or principle that makes it correct.',
    'Return ONLY a JSON object matching the response schema.',
  ].join('\n')

  return requestWithFallback([{ text: prompt }], apiKey, solveSchema, 4096, (text) => {
  let parsed: { answerIndex?: unknown; explanation?: unknown; difficulty?: unknown }
  try {
    parsed = JSON.parse(stripCodeFence(text)) as typeof parsed
  } catch {
    throw new Error('The AI service returned a response that could not be parsed. Please try again.')
  }

  const answerIndex = typeof parsed.answerIndex === 'number' ? Math.floor(parsed.answerIndex) : -1
  const explanation = typeof parsed.explanation === 'string' ? parsed.explanation.trim() : ''
  if (answerIndex < 0 || answerIndex >= input.options.length || !explanation) {
    throw new Error('The AI service could not determine a valid answer. Please try again.')
  }

  return {
    answerIndex,
    explanation,
    difficulty: normaliseDifficulty(parsed.difficulty),
  }
  })
}

/** Builds a verified-first study note from existing question-bank content. */
export interface NoteGenerationInput {
  programName: string
  subjectName: string
  topicName: string
  questions: Array<{ prompt: string; explanation: string; source?: 'question-bank' | 'flashcard' }>
  /** Note cards already saved for this topic, used to prevent repeated sections. */
  existingNotes?: Array<{ title: string; label?: string; summary: string }>
  references?: TextbookReference[]
  light?: boolean
}

const noteBlockSchema = {
  type: 'OBJECT',
  properties: {
    type: { type: 'STRING', enum: ['text', 'equation', 'image'] },
    content: { type: 'STRING' },
    caption: { type: 'STRING' },
  },
  required: ['type', 'content'],
}

const noteSchema = {
  type: 'OBJECT',
  properties: {
    sections: {
      type: 'ARRAY',
      minItems: 3,
      maxItems: 7,
      items: {
        type: 'OBJECT',
        properties: {
          sectionTitle: { type: 'STRING' },
          subtopics: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                title: { type: 'STRING' },
                description: { type: 'STRING' },
                blocks: { type: 'ARRAY', items: noteBlockSchema },
              },
              required: ['title', 'description', 'blocks'],
            },
          },
        },
        required: ['sectionTitle', 'subtopics'],
      },
    },
  },
  required: ['sections'],
}

export async function generateStudyNote(input: NoteGenerationInput, apiKey: string) {
  // Keep the prompt small so serverless generation finishes well before gateway timeouts.
  const noteRefLimit = input.light ? 5000 : 10_000
  const noteQuery = `${input.subjectName} ${input.topicName}`
  const hasReferences = sanitizeReferences(input.references, noteRefLimit, noteQuery).length > 0
  const maxQuestions = hasReferences ? (input.light ? 3 : 5) : (input.light ? 5 : 12)
  const bankSources = input.questions.filter((item) => item.source !== 'flashcard')
  const flashcardSources = input.questions.filter((item) => item.source === 'flashcard')
  // Keep both bank and flashcard evidence in the prompt when both are available;
  // otherwise a long question list could starve the flashcard half entirely.
  const sourcePool = input.questions.length <= maxQuestions
    ? input.questions
    : [
        ...flashcardSources.slice(0, Math.max(1, Math.ceil(maxQuestions * 0.3))),
        ...bankSources.slice(0, maxQuestions),
        ...flashcardSources.slice(Math.max(1, Math.ceil(maxQuestions * 0.3))),
      ].slice(0, maxQuestions)
  const source = sourcePool.map((item) => ({
    prompt: item.prompt.slice(0, input.light ? 220 : 320),
    explanation: item.explanation.slice(0, input.light ? 280 : 420),
    source: item.source === 'flashcard' ? 'flashcard' as const : 'question-bank' as const,
  }))
  const existingNotes = (input.existingNotes ?? [])
    .filter((item) => item && typeof item.title === 'string')
    .slice(0, 40)
    .map((item) => ({
      title: item.title.trim().slice(0, 160),
      label: typeof item.label === 'string' ? item.label.trim().slice(0, 120) : '',
      summary: typeof item.summary === 'string' ? item.summary.trim().slice(0, 900) : '',
    }))
  const prompt = [
    'You are a board exam reviewer preparing study notes from the selected source textbooks and/or an existing question bank.',
    '',
    `Exam: ${input.programName}. Subject: ${input.subjectName}. Topic: ${input.topicName}.`,
    ...referenceGuidance(input.references, noteRefLimit, noteQuery),
    ...(hasReferences
      ? [
          '',
          'SOURCE MIX (70/30 RATIO): about 70% of the generated note content must be grounded directly in the USER-SELECTED SOURCE TEXTBOOK REFERENCES above. The remaining 30% must be grounded in the supplied QUESTION BANK and FLASHCARD material below. Do not replace that 30% with generic material invented without support from the supplied bank/card sources. Use the textbook as the primary authority, then use the bank/card material for complementary concepts, exam emphasis, conditions, traps and equivalent forms. Never label which parts came from which source.',
        ]
      : [
          '',
          'SOURCE MODE (100% QUESTION BANK + FLASHCARDS): no source textbook is assigned or grounded for this topic. Every generated note section must be derived from the supplied QUESTION BANK and FLASHCARD material below. Do not use textbook content, citations or unsupported generic concepts to fill the response.',
        ]),
    '',
    source.length > 0
      ? hasReferences
        ? 'Turn the textbook material and the underlying ideas in the supplied question-bank entries and flashcards into study note cards grouped by SECTION, maintaining the 70/30 source mix above.'
        : 'Turn only the underlying ideas in the supplied question-bank entries and flashcards into study note cards grouped by SECTION.'
      : 'Build summary study note cards grouped by SECTION directly from the selected source textbooks and the exam topic above.',
    'Do NOT copy questions verbatim and do NOT write new quiz questions. Summarize the knowledge instead.',
    ...(source.length > 0
      ? ['', 'QUESTION BANK AND FLASHCARD MATERIAL:', ...source.map((item, index) => `${index + 1}. ${item.source === 'flashcard' ? 'FLASHCARD' : 'QUESTION BANK'}: ${item.prompt}\n   Explanation/answer: ${item.explanation}`)]
      : []),
    ...(existingNotes.length > 0
      ? [
          '',
          'ALREADY SAVED NOTE CARDS FOR THIS TOPIC — these cards are already covered, including their textbook-grounded definitions, formulas, classifications and explanations. Do not create a section that repeats any card or its underlying idea, even if the source textbook uses different wording. Compare meaning, not just exact titles. Generate only complementary sections that are not already covered:',
          ...existingNotes.map((item, index) => `${index + 1}. ${item.title}${item.label && item.label !== item.title ? ` (${item.label})` : ''}: ${item.summary}`),
        ]
      : []),
    ...(existingNotes.length > 0
      ? [
          'Before returning each section, perform a semantic coverage check against every saved card above. Treat a renamed, reordered or paraphrased definition, formula, relationship, classification, process or worked principle as the same covered idea. If a proposed section would teach substantially the same idea or repeat the same equation family, omit it and choose a genuinely uncovered section. Saved cards may be verified or unverified; both are protected from duplication.',
          'PRIORITISE NEW MATERIAL: build sections first from the supplied question-bank entries, flashcards and textbook passages whose concepts are not represented in the saved cards above. Do not keep returning the same covered concepts under a new heading. If there are still uncovered areas in the supplied sources or textbook, cover those rather than repeating saved cards.',
        ]
      : []),
    '',
    'Return 3 to 7 "sections". Each section becomes ONE note card: multiple related subtopics that belong to the same section title MUST be grouped into that SINGLE section card (e.g. section "Transistor Operation" containing subtopics "Active Region", "Saturation Region", "Cutoff Region"). If subtopics belong to different section titles, put them in SEPARATE section cards — never split one section across cards and never mix subtopics from different sections in one card.',
    'Each section has:',
    '- "sectionTitle": the broad section name (e.g. "Transistor Operation").',
    '- "subtopics": include as many distinct, relevant subtopics as belong to this section. Do not impose an artificial subtopic limit and do not split related subtopics into separate section cards just to shorten the response. Each subtopic has:',
    '  - "title": the short subtopic title (e.g. "Active Region").',
    '  - "description": 1 to 2 sentences explaining that subtopic.',
    `  - "blocks" (1 to ${input.light ? 4 : 6} blocks): the FIRST block MUST be a "text" block whose "content" equals the subtopic "title" and whose "caption" equals the "description". Add relevant "equation", "text" or "image" blocks after it. Spend most of the budget on the primary equation PLUS its equivalent, rearranged and derived forms — not filler prose.`,
    'Each block has a type: "text", "equation" or "image".',
    '- "equation": ONE formal, standalone scientific equation per block — never concatenate several equations onto one line. Use minimal, textbook-style parentheses: no brackets around simple fractions or single variables.',
    '- Give each equation a useful short "caption" naming the meaning, unit or given value of its variables when helpful. CRITICAL: put EACH variable or statement on its OWN line separated by a real newline (\\n) — NEVER separate statements with commas or semicolons. BAD: "V_{max} = full scale voltage (V), I_{fs} = full scale current (A), R_{m} = multiplier resistance (Ω)". GOOD (three lines): "V_{max} = full scale voltage (V)\\nI_{fs} = full scale current (A)\\nR_{m} = multiplier resistance (Ω)". NEVER repeat the formula itself as the caption.',
    '- "image": only when a diagram would genuinely help; content should be a brief description of the image to add, not a URL.',
    '',
    ...NOTE_MATH_RULES,
    ...NOTE_FORMULA_FAMILIES,
    ...NOTE_CONTENT_RULES,
    ...UNIQUENESS_RULES,
    'Return ONLY a JSON object matching the response schema.',
  ].join('\n')

  return requestWithFallback([{ text: prompt }], apiKey, noteSchema, input.light ? 4096 : 8192, (text) => {
    type RawBlock = { type?: unknown; content?: unknown; caption?: unknown }
    type RawSubtopic = { title?: unknown; description?: unknown; blocks?: RawBlock[] }
    type RawSection = { sectionTitle?: unknown; subtopics?: RawSubtopic[] }
    let parsed: {
      sections?: RawSection[]
      sectionTitle?: unknown
      concepts?: Array<RawSubtopic & { label?: unknown; sectionTitle?: unknown }>
      title?: unknown
      blocks?: RawBlock[]
    }
    try {
      parsed = JSON.parse(stripCodeFence(text)) as typeof parsed
    } catch {
      throw new Error('The AI service returned a response that could not be parsed. Please try again.')
    }
    const signature = (text: string) =>
      text
        .replace(/\\(?:frac|sqrt|text|mathrm|left|right|times|div|cdot|approx|leq|geq|pm)/g, '')
        .replace(/[{}]/g, '')
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
    const mapBlocks = (blocks: RawBlock[] = []) =>
      blocks
        .filter((block) => ['text', 'equation', 'image'].includes(String(block.type)))
        .map((block, index) => {
          const content = typeof block.content === 'string' ? block.content.trim() : ''
          const rawCaption = typeof block.caption === 'string' ? normalizeCaptionLines(block.caption.trim()) : undefined
          // Drop captions that just repeat the formula (even if one is LaTeX and one plain Unicode).
          const caption = rawCaption && signature(rawCaption) !== signature(content) ? rawCaption : undefined
          return {
            id: `gen-block-${index}-${crypto.randomUUID()}`,
            type: block.type as 'text' | 'equation' | 'image',
            content,
            caption,
          }
        })
        .filter((block) => block.content)

    const mapSubtopic = (raw: RawSubtopic) => {
      const title = typeof raw.title === 'string' ? raw.title.trim() : ''
      const description = typeof raw.description === 'string' ? raw.description.trim() : ''
      const mapped = mapBlocks(raw.blocks)
      if (title && description) {
        if (mapped.length > 0 && mapped[0].type === 'text') {
          mapped[0] = { ...mapped[0], content: title, caption: description }
        } else {
          mapped.unshift({
            id: `gen-block-0-${crypto.randomUUID()}`,
            type: 'text',
            content: title,
            caption: description,
          })
        }
      }
      return { title, description, blocks: mapped }
    }

    // Normalise both the new grouped schema and legacy concept-list responses.
    let rawSections: RawSection[] = []
    if (Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      rawSections = parsed.sections
    } else if (Array.isArray(parsed.concepts) && parsed.concepts.length > 0) {
      const groups = new Map<string, RawSubtopic[]>()
      for (const concept of parsed.concepts) {
        const key = typeof concept.sectionTitle === 'string' && concept.sectionTitle.trim()
          ? concept.sectionTitle.trim()
          : typeof concept.label === 'string' && concept.label.trim()
            ? concept.label.trim()
            : (typeof parsed.sectionTitle === 'string' && parsed.sectionTitle.trim()) || 'Study Notes'
        const list = groups.get(key) ?? []
        list.push(concept)
        groups.set(key, list)
      }
      rawSections = [...groups].map(([sectionTitle, subtopics]) => ({ sectionTitle, subtopics }))
    } else {
      rawSections = [{
        sectionTitle: typeof parsed.sectionTitle === 'string' ? parsed.sectionTitle.trim() : undefined,
        subtopics: [{ title: parsed.title, description: undefined, blocks: parsed.blocks }],
      }]
    }

    const sections = rawSections
      .map((section) => ({
        sectionTitle: typeof section.sectionTitle === 'string' ? section.sectionTitle.trim() : '',
        subtopics: (section.subtopics ?? []).map(mapSubtopic).filter((s) => s.title && s.blocks.length > 0),
      }))
      .filter((section) => section.sectionTitle && section.subtopics.length > 0)

    if (sections.length === 0) {
      throw new Error('No usable note content was generated. Please try again.')
    }
    const concepts = sections.flatMap((section) =>
      section.subtopics.map((subtopic) => ({ ...subtopic, sectionTitle: section.sectionTitle })),
    )
    const fallbackTitle = typeof parsed.sectionTitle === 'string' && parsed.sectionTitle.trim()
      ? parsed.sectionTitle.trim()
      : sections[0].sectionTitle
    return { sectionTitle: fallbackTitle, title: fallbackTitle, blocks: sections[0].subtopics[0].blocks, concepts, sections }
  }, input.light
    ? { timeoutMs: 12_000, totalDeadlineMs: 16_000, models: [FALLBACK_MODELS[0], GEMINI_MODEL] as readonly string[] }
    : { timeoutMs: 20_000, totalDeadlineMs: 28_000 })
}

/** Extracts questions and answers from a base64-encoded PDF. */
export async function extractQuestionsFromPdf(
  input: GenerateQuestionsInput,
  apiKey: string,
  pdfBase64: string,
  fileName: string,
): Promise<Question[]> {
  return callGemini(
    [
      { text: buildExtractPrompt(input, fileName) },
      { inline_data: { mime_type: 'application/pdf', data: pdfBase64 } },
    ],
    apiKey,
    input,
  )
}

const digestSchema = {
  type: 'OBJECT',
  properties: {
    referenceText: { type: 'STRING' },
  },
  required: ['referenceText'],
}

/** Maximum number of PDF pages per Gemini request when digesting a textbook. */
const DIGEST_BATCH_PAGES = 10

/** Uniqueness rules for the digest prompt. */
const DIGEST_UNIQUENESS_RULES = [
  '- Do not duplicate: each concept, equation and principle must appear only once in this digest.',
  '- If the same idea already appears elsewhere in this PDF, express it only once and do not repeat it in another portion.',
]

function parseDigestResponse(text: string): string {
  let parsed: { referenceText?: unknown }
  try {
    parsed = JSON.parse(stripCodeFence(text)) as typeof parsed
  } catch {
    throw new Error('Could not read this textbook PDF. Please try a smaller file.')
  }
  const digest = typeof parsed.referenceText === 'string' ? parsed.referenceText.trim().slice(0, 4000) : ''
  if (!digest) throw new Error('No usable reference content was found in this PDF.')
  return digest
}

/** Merges per-batch digests into one deduplicated reference text. */
function mergeDigestLines(digests: string[]): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const digest of digests) {
    for (const line of digest.split('\n')) {
      const trimmed = line.trim()
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed)
        lines.push(trimmed)
      }
    }
  }
  return lines.join('\n')
}

function buildDigestPrompt(fileName: string, pageRange?: string): string {
  return [
    'You are a board exam reviewer building a compact study reference from an uploaded textbook PDF.',
    `Source file: ${fileName}`,
    ...(pageRange ? [`Pages in this portion: ${pageRange}`] : []),
    '',
    'Extract a dense, exam-ready reference digest (maximum 3000 characters):',
    '- Cover only the pages listed above; do not invent content that is not present in this portion.',
    '- The chapter/section outline and key terminology with formal definitions.',
    '- Core principles, laws and the most useful equations INCLUDING equivalent and derived forms, written in plain Unicode with braced subscripts (no LaTeX, no backslashes, upright stacked fractions via numerator/denominator).',
    '- Conditions of applicability, units, common exam traps and typical problem types.',
    '- Preserve the textbook terminology and notation; do not write quiz questions and do not copy long passages verbatim.',
    ...DIGEST_UNIQUENESS_RULES,
    '',
    'Return ONLY a JSON object matching the response schema.',
  ].join('\n')
}

/** Digests a single page-range subset of a textbook PDF. */
async function digestPageRange(
  apiKey: string,
  fileName: string,
  batchBase64: string,
  pageRange: string,
): Promise<string> {
  return requestWithFallback(
    [
      { text: buildDigestPrompt(fileName, pageRange) },
      { inline_data: { mime_type: 'application/pdf', data: batchBase64 } },
    ],
    apiKey,
    digestSchema,
    4096,
    (text) => parseDigestResponse(text),
  )
}

/** Maximum characters retained across all batches of a large textbook PDF. */
const MAX_DIGEST_TOTAL_CHARS = 400_000

/** Splits the PDF into page batches, digests each batch, and merges the results. */
async function digestTextbookBatched(
  input: { fileName?: string; fileData?: string; filePath?: string; pageRange?: string },
  apiKey: string,
): Promise<string> {
  const fileName = input.fileName ?? 'textbook.pdf'

  // Fast path: client already sliced a single page batch (avoids server OOM & 60s timeouts on 200 MB PDFs).
  if (input.fileData && input.pageRange) {
    return digestPageRange(apiKey, fileName, input.fileData, input.pageRange)
  }

  let fileData = input.fileData
  if (!fileData && input.filePath) {
    // The PDF is already stored (e.g. Supabase Storage); fetch it server-side.
    const bytes = await readTextbookPdf(input.filePath)
    fileData = Buffer.from(bytes).toString('base64')
  }
  if (!fileData) throw new Error('A PDF is required to read this textbook.')
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(fileData)
  } catch {
    throw new Error('Could not read this textbook PDF. Please try a smaller file.')
  }
  const totalPages = doc.getPageCount()
  if (totalPages === 0) throw new Error('No pages found in this PDF.')

  const digests: string[] = []
  for (let start = 0; start < totalPages; start += DIGEST_BATCH_PAGES) {
    const end = Math.min(start + DIGEST_BATCH_PAGES, totalPages)
    const subset = await PDFDocument.create()
    const indices: number[] = []
    for (let index = start; index < end; index += 1) indices.push(index)
    const pages = await subset.copyPages(doc, indices)
    for (const page of pages) subset.addPage(page)
    const batchBase64 = await subset.saveAsBase64()
    try {
      const digest = await digestPageRange(apiKey, fileName, batchBase64, `${start + 1}-${end}`)
      if (digest.trim()) digests.push(digest.trim())
    } catch {
      // A single failing batch should not discard the rest of the PDF.
      console.warn(`[Studdi] Textbook study material needs another pass for pages ${start + 1}-${end}.`)
    }
  }
  if (digests.length === 0) throw new Error('No usable reference content was found in this PDF.')
  return mergeDigestLines(digests).slice(0, MAX_DIGEST_TOTAL_CHARS)
}

/** Summarises an uploaded textbook PDF (or a single client-sliced page batch) into a reusable reference digest. */
export async function digestTextbook(
  input: { fileName?: string; fileData?: string; filePath?: string; pageRange?: string },
  apiKey: string,
): Promise<string> {
  return digestTextbookBatched(input, apiKey)
}
