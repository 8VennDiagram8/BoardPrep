import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  FileImage,
  Folder,
  FolderOpen,
  GripVertical,
  LoaderCircle,
  Plus,
  Sigma,
  Sparkles,
  Trash2,
  Type,
  WandSparkles,
  X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from 'react'
import katex from 'katex'

const EquationEditor = lazy(() =>
  import('../components/EquationEditor').then((module) => ({ default: module.EquationEditor })),
)
import { SourceTextbookStatus } from '../components/SourceTextbookPicker'
import { Badge, EmptyState } from '../components/ui'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { requestGeneratedNote } from '../lib/gemini'
import { createId, readLocal, writeLocal } from '../lib/local'
import type { NoteBlock, NoteBlockType, ProgramId, StudyNote } from '../lib/types'
import { braceIndices, formatCaption, normalizeEquationCaption } from '../lib/mathText'
import { friendlyStudyMessage } from '../lib/userMessages'
import { cn } from '../lib/utils'

type Level =
  | { kind: 'subjects' }
  | { kind: 'topics'; subjectId: string }
  | { kind: 'notes'; subjectId: string; topicId: string }

function newBlock(type: NoteBlockType): NoteBlock {
  return { id: `block-${createId()}`, type, content: '', caption: '' }
}

const LABEL_COLORS = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7',
]

/** Renders stored LaTeX with KaTeX; plain text still renders fine. */
function renderFormula(latex: string): string {
  try {
    return katex
      .renderToString(braceIndices(latex), { throwOnError: false, displayMode: true })
      // Strip the accessible MathML copy so it can never render as a visible duplicate.
      .replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, '')
  } catch {
    return latex
  }
}

/** Hide captions that merely repeat the block's own content (e.g. duplicate formula text). */
function visibleCaption(block: NoteBlock): string {
  const caption = (block.caption ?? '').trim()
  if (!caption) return ''
  const signature = (text: string) =>
    text
      .replace(/\\(?:frac|sqrt|text|mathrm|left|right|times|div|cdot|approx|leq|geq|pm)/g, '')
      .replace(/[{}]/g, '')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
  if (signature(caption) === signature(block.content.trim())) return ''
  return normalizeEquationCaption(caption)
}

function noteDedupKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const NOTE_DEDUP_STOPWORDS = new Set([
  'about', 'after', 'also', 'because', 'before', 'being', 'between', 'both', 'could',
  'does', 'from', 'have', 'into', 'more', 'most', 'other', 'over', 'same', 'should',
  'such', 'than', 'that', 'their', 'these', 'this', 'those', 'through', 'under',
  'using', 'very', 'what', 'when', 'where', 'which', 'with', 'would',
  'concept', 'concepts', 'definition', 'definitions', 'example', 'examples',
  'explain', 'explains', 'explanation', 'important', 'overview', 'principle',
  'principles', 'section', 'summary', 'topic',
])

function noteStem(token: string): string {
  if (token.length >= 7 && token.endsWith('ies')) return `${token.slice(0, -3)}y`
  if (token.length >= 7 && token.endsWith('ing')) return token.slice(0, -3)
  if (token.length >= 6 && token.endsWith('ed')) return token.slice(0, -2)
  if (token.length >= 6 && token.endsWith('es')) return token.slice(0, -2)
  if (token.length >= 5 && token.endsWith('s')) return token.slice(0, -1)
  return token
}

function noteMeaningTokens(value: string): Set<string> {
  return new Set(
    noteDedupKey(value)
      .split(' ')
      .map(noteStem)
      .filter((token) => token.length >= 4 && !NOTE_DEDUP_STOPWORDS.has(token)),
  )
}

function notePhrases(value: string): Set<string> {
  const tokens = [...noteMeaningTokens(value)]
  const phrases = new Set<string>()
  for (let index = 0; index < tokens.length - 1; index += 1) {
    phrases.add(`${tokens[index]} ${tokens[index + 1]}`)
  }
  return phrases
}

function noteFormulaKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\\[a-z]+/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

function setSharedCount(left: Set<string>, right: Set<string>): number {
  let shared = 0
  for (const value of left) if (right.has(value)) shared += 1
  return shared
}

function tokenOverlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  return setSharedCount(left, right) / Math.min(left.size, right.size)
}

function phraseOverlap(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  return setSharedCount(left, right) / Math.min(left.size, right.size)
}

type NoteDuplicateFingerprint = {
  titleKey: string
  titleTokens: Set<string>
  bodyKey: string
  bodyTokens: Set<string>
  phrases: Set<string>
  subtopicKeys: string[]
  subtopicTokens: Set<string>[]
  formulaKeys: string[]
}

function fingerprintNote(title: string, label: string | undefined, blocks: NoteBlock[]): NoteDuplicateFingerprint {
  const text = [title, label ?? '', ...blocks.flatMap((block) => [block.content, block.caption ?? ''])].join(' ')
  const subtopics = blocks.filter((block) => block.heading).map((block) => block.content).filter(Boolean)
  const fallbackSubtopic = label && noteDedupKey(label) !== noteDedupKey(title) ? [label] : []
  return {
    titleKey: noteDedupKey(title),
    titleTokens: noteMeaningTokens(title),
    bodyKey: noteDedupKey(text),
    bodyTokens: noteMeaningTokens(text),
    phrases: notePhrases(text),
    subtopicKeys: [...subtopics, ...fallbackSubtopic].map(noteDedupKey).filter(Boolean),
    subtopicTokens: [...subtopics, ...fallbackSubtopic].map(noteMeaningTokens).filter((tokens) => tokens.size > 0),
    formulaKeys: blocks
      .filter((block) => block.type === 'equation')
      .map((block) => noteFormulaKey(`${block.content} ${block.caption ?? ''}`))
      .filter((formula) => formula.length >= 3),
  }
}

function isDuplicateFingerprint(
  candidate: NoteDuplicateFingerprint,
  cards: NoteDuplicateFingerprint[],
): boolean {
  return cards.some((card) => {
    if (candidate.titleKey && candidate.titleKey === card.titleKey) return true
    if (candidate.bodyKey && candidate.bodyKey === card.bodyKey) return true
    const titleShared = setSharedCount(candidate.titleTokens, card.titleTokens)
    if (titleShared >= 2 && tokenOverlap(candidate.titleTokens, card.titleTokens) >= 0.6) return true

    const matchingSubtopics = candidate.subtopicTokens.filter((candidateSubtopic) =>
      card.subtopicTokens.some((savedSubtopic) => {
        const shared = setSharedCount(candidateSubtopic, savedSubtopic)
        return shared >= 2 && tokenOverlap(candidateSubtopic, savedSubtopic) >= 0.6
      }),
    ).length
    if (matchingSubtopics >= 1 && matchingSubtopics >= Math.max(1, Math.ceil(candidate.subtopicTokens.length * 0.5))) return true

    const sharedFormulas = candidate.formulaKeys.filter((formula) => card.formulaKeys.includes(formula)).length
    if (sharedFormulas > 0 && candidate.formulaKeys.length <= card.formulaKeys.length + 1) return true

    const bodyShared = setSharedCount(candidate.bodyTokens, card.bodyTokens)
    const bodyOverlap = tokenOverlap(candidate.bodyTokens, card.bodyTokens)
    const sharedPhrases = setSharedCount(candidate.phrases, card.phrases)
    const phraseSimilarity = phraseOverlap(candidate.phrases, card.phrases)
    if (bodyShared >= 5 && bodyOverlap >= 0.58) return true
    if (bodyShared >= 4 && bodyOverlap >= 0.45 && sharedPhrases >= 2 && phraseSimilarity >= 0.4) return true
    return false
  })
}

/** Conservative check used to prioritise question/flashcard sources not yet covered by saved notes. */
function isSourceCoveredByNotes(
  source: { prompt: string; explanation: string },
  savedFingerprints: NoteDuplicateFingerprint[],
): boolean {
  const text = `${source.prompt} ${source.explanation}`
  const key = noteDedupKey(text)
  const tokens = noteMeaningTokens(text)
  const phrases = notePhrases(text)
  if (tokens.size < 2) return false
  return savedFingerprints.some((card) => {
    if (key && key === card.bodyKey) return true
    const shared = setSharedCount(tokens, card.bodyTokens)
    if (shared >= 3 && tokenOverlap(tokens, card.bodyTokens) >= 0.6) return true
    const sharedPhrases = setSharedCount(phrases, card.phrases)
    return sharedPhrases >= 2 && phraseOverlap(phrases, card.phrases) >= 0.45
  })
}

function noteSourceCursorKey(userId: string, topicId: string): string {
  return `note-source-cursor:${userId}:${topicId}`
}

function LabelFilterDropdown({
  value,
  options,
  onChange,
}: {
  value: string
  options: Array<{ label: string; color: string }>
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find((option) => option.label === value)

  useEffect(() => {
    if (!open) return
    function closeOnOutsideClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [open])

  function choose(next: string) {
    onChange(next)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="relative min-w-44">
      <button
        type="button"
        className="input flex w-full items-center justify-between gap-3 !py-1.5 !text-xs"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2 truncate" style={selected ? { color: selected.color } : undefined}>
          {selected && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: selected.color }} />}
          <span className="truncate">{selected?.label ?? 'All labels'}</span>
        </span>
        <ChevronDown size={14} className="shrink-0 text-muted" />
      </button>
      {open && (
        <div className="scrollbar-thin absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg" role="listbox">
          <button
            type="button"
            role="option"
            aria-selected={value === 'all'}
            className={cn('flex w-full items-center px-3 py-2 text-left text-xs hover:bg-surface-2', value === 'all' && 'bg-surface-2 font-semibold')}
            onClick={() => choose('all')}
          >
            All labels
          </button>
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              role="option"
              aria-selected={value === option.label}
              className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-2', value === option.label && 'bg-surface-2 font-semibold')}
              onClick={() => choose(option.label)}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: option.color }} />
              <span style={{ color: option.color }}>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function NotesPanel() {
  const { catalog, notes, storeNote, removeNote, reorderNotes, availablePrograms, referencesForTarget } = useApp()
  const { user } = useAuth()
  const [programId, setProgramId] = useState<ProgramId>(() => availablePrograms[0]?.id ?? 'ecele')
  const [level, setLevel] = useState<Level>({ kind: 'subjects' })
  const [draft, setDraft] = useState<StudyNote | null>(null)
  const [labelFilter, setLabelFilter] = useState('all')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const subjects = catalog.subjects.filter((item) => item.programId === programId)
  const activeSubjectId = level.kind === 'subjects' ? '' : level.subjectId
  const activeTopicId = level.kind === 'notes' ? level.topicId : ''
  const activeReferences = level.kind === 'notes' ? referencesForTarget(programId, activeSubjectId, activeTopicId) : []
  const topics = catalog.topics.filter((item) => item.subjectId === activeSubjectId)
  const topicNotes = notes.filter((item) =>
    item.programId === programId &&
    item.subjectId === activeSubjectId &&
    item.topicId === activeTopicId,
  )
  const usedLabels = Array.from(new Set(topicNotes.map((item) => item.label).filter(Boolean)))
  const labelOptions = usedLabels.map((label) => ({
    label,
    color: topicNotes.find((item) => item.label === label)?.labelColor ?? '#6366f1',
  }))
  const categoryNotes = labelFilter === 'all'
    ? topicNotes
    : topicNotes.filter((item) => item.label === labelFilter)

  async function moveNote(draggedId: string, targetId: string) {
    if (draggedId === targetId) return
    const ids = topicNotes.map((item) => item.id)
    const from = ids.indexOf(draggedId)
    const to = ids.indexOf(targetId)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ...ids.splice(from, 1))
    await reorderNotes(ids)
  }
  const bankQuestions = catalog.questions.filter((item) =>
    item.programId === programId &&
    item.subjectId === activeSubjectId &&
    item.topicId === activeTopicId,
  )
  const bankFlashcards = catalog.flashcards.filter((item) =>
    item.programId === programId &&
    item.subjectId === activeSubjectId &&
    item.topicId === activeTopicId,
  )
  const noteSource = [
    ...bankQuestions.map((item) => ({ prompt: item.prompt, explanation: item.explanation, source: 'question-bank' as const })),
    ...bankFlashcards.map((item) => ({ prompt: `Concept: ${item.front}`, explanation: item.back, source: 'flashcard' as const })),
  ]

  useEffect(() => {
    if (!lightbox) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightbox])

  function changeProgram(next: ProgramId) {
    setProgramId(next)
    setLevel({ kind: 'subjects' })
    setDraft(null)
  }

  function subjectNoteCount(subjectId: string) {
    return notes.filter((item) => item.programId === programId && item.subjectId === subjectId).length
  }

  function topicNoteCount(topicId: string) {
    return notes.filter((item) =>
      item.programId === programId && item.subjectId === activeSubjectId && item.topicId === topicId,
    ).length
  }

  async function fetchConcepts() {
    setError(null)
    setNotice(null)
    if (noteSource.length === 0 && activeReferences.length === 0) {
      setError('Add source textbooks in Settings, or generate questions/flashcards in this topic first.')
      return
    }
    setBusy(true)
    try {
      // Prioritise question/flashcard sources whose concepts are not yet covered by
      // saved note cards, and rotate through them between fetches so repeated clicks
      // send a new batch instead of the same first few questions every time.
      const savedCards = topicNotes.map((note) => fingerprintNote(note.title, note.label, note.blocks))
      const uncoveredSources = noteSource.filter((item) => !isSourceCoveredByNotes(item, savedCards))
      const coveredSources = noteSource.filter((item) => isSourceCoveredByNotes(item, savedCards))
      const cursorKey = noteSourceCursorKey(user?.id ?? 'anonymous', activeTopicId)
      const offset = uncoveredSources.length > 0
        ? ((readLocal<number>(cursorKey, 0) % uncoveredSources.length) + uncoveredSources.length) % uncoveredSources.length
        : 0
      const prioritizedSources = uncoveredSources.length > 0
        ? [...uncoveredSources.slice(offset), ...uncoveredSources.slice(0, offset), ...coveredSources]
        : noteSource
      if (uncoveredSources.length > 0) {
        writeLocal(cursorKey, (offset + 3) % uncoveredSources.length)
      }

      const generated = await requestGeneratedNote({
        programName: catalog.programs.find((item) => item.id === programId)?.name ?? programId,
        subjectName: catalog.subjects.find((item) => item.id === activeSubjectId)?.name ?? 'Subject',
        topicName: catalog.topics.find((item) => item.id === activeTopicId)?.name ?? 'Topic',
        questions: prioritizedSources,
        existingNotes: topicNotes.map((note) => ({
          title: note.title,
          label: note.label,
          summary: note.blocks
            .map((block) => [block.content, block.caption].filter(Boolean).join(' — '))
            .join(' | '),
        })),
        references: activeReferences,
      })
      const topicLabel = catalog.topics.find((item) => item.id === activeTopicId)?.name ?? ''
      // Grouped sections from Gemini; fall back to grouping flat concepts by section/label.
      const sections = generated.sections?.length
        ? generated.sections
        : (() => {
            const concepts = generated.concepts?.length
              ? generated.concepts
              : [{ title: generated.title, description: undefined, blocks: generated.blocks, sectionTitle: generated.sectionTitle }]
            const groups = new Map<string, typeof concepts>()
            for (const concept of concepts) {
              const key = concept.sectionTitle?.trim() || concept.label?.trim() || generated.sectionTitle?.trim() || topicLabel
              const list = groups.get(key) ?? []
              list.push(concept)
              groups.set(key, list)
            }
            return [...groups].map(([sectionTitle, subtopics]) => ({ sectionTitle, subtopics }))
          })()
      // The model receives saved cards as context, but enforce the same rule in
      // the client so a repeated section can never be stored accidentally.
      const acceptedSections: NoteDuplicateFingerprint[] = []
      const freshSections = sections.filter((section) => {
        const blocks: NoteBlock[] = section.subtopics.flatMap((subtopic) => [
          { id: 'generated-heading', type: 'text' as const, content: subtopic.title, caption: subtopic.description ?? '', heading: true },
          ...subtopic.blocks,
        ])
        const candidate = fingerprintNote(section.sectionTitle, undefined, blocks)
        if (isDuplicateFingerprint(candidate, [...savedCards, ...acceptedSections])) return false
        acceptedSections.push(candidate)
        return true
      })
      const basePosition = notes.filter((item) => item.topicId === activeTopicId).length
      let totalSubtopics = 0
      const created: StudyNote[] = freshSections
        .filter((section) => section.sectionTitle && section.subtopics.length > 0)
        .map((section, index) => {
          const blocks: StudyNote['blocks'] = []
          for (const subtopic of section.subtopics) {
            const mapped: StudyNote['blocks'] = subtopic.blocks.map((block) => ({ ...block, id: `block-${createId()}` }))
            if (subtopic.title && subtopic.description) {
              if (mapped[0]?.type === 'text') {
                mapped[0] = { ...mapped[0], content: subtopic.title, caption: subtopic.description }
              } else {
                mapped.unshift({ id: `block-${createId()}`, type: 'text', content: subtopic.title, caption: subtopic.description })
              }
            }
            if (mapped[0]?.type === 'text') mapped[0] = { ...mapped[0], heading: true }
            blocks.push(...mapped)
            totalSubtopics += 1
          }
          return {
            id: `note-${createId()}`,
            userId: user?.id ?? 'anonymous',
            programId,
            subjectId: activeSubjectId,
            topicId: activeTopicId,
            title: section.sectionTitle,
            blocks,
            label: section.subtopics.length > 1 ? section.sectionTitle : section.subtopics[0].title,
            labelColor: LABEL_COLORS[index % LABEL_COLORS.length],
            position: basePosition + index,
            verified: false,
            source: 'generated',
            createdAt: new Date().toISOString(),
          }
        })
      for (const note of created) {
        await storeNote(note)
      }
      const duplicatesSkipped = sections.length - freshSections.length
      const allBankSourcesCovered = noteSource.length > 0 && uncoveredSources.length === 0
      setNotice(created.length > 0
        ? `Created ${created.length} new section card${created.length === 1 ? '' : 's'} with ${totalSubtopics} subtopic${totalSubtopics === 1 ? '' : 's'}.${duplicatesSkipped > 0 ? ` Skipped ${duplicatesSkipped} duplicate section${duplicatesSkipped === 1 ? '' : 's'}.` : ''} Review and verify each one.`
        : sections.length === 0
          ? 'The System returned no new note sections for this topic. Please try fetching again.'
          : allBankSourcesCovered
            ? `Every question-bank and flashcard concept for this topic is already covered by your saved note cards, so no duplicate cards were added.${activeReferences.length > 0 ? ' If your source textbooks still have uncovered areas, fetch again for different textbook sections.' : ''}`
            : `The fetched sections repeated concepts already saved for this topic, so no duplicate cards were added.${uncoveredSources.length > 0 ? ' Uncovered questions and concepts still remain — fetching again will prioritise a different set of sources.' : ' Try fetching again to target uncovered textbook areas.'}`)
    } catch (cause) {
      setError(friendlyStudyMessage(cause, 'The study assistant could not prepare these concepts. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  function startBlank() {
    setError(null)
    setDraft({
      id: `note-${createId()}`,
      userId: user?.id ?? 'anonymous',
      programId,
      subjectId: activeSubjectId,
      topicId: activeTopicId,
      title: '',
      blocks: [newBlock('text')],
      label: '',
      labelColor: LABEL_COLORS[0],
      position: notes.filter((item) => item.topicId === activeTopicId).length,
      verified: true,
      source: 'manual',
      createdAt: new Date().toISOString(),
    })
  }

  function updateDraft(patch: Partial<StudyNote>) {
    setDraft((current) => (current ? { ...current, ...patch } : current))
  }

  function updateBlock(id: string, patch: Partial<NoteBlock>) {
    setDraft((current) => current
      ? { ...current, blocks: current.blocks.map((block) => block.id === id ? { ...block, ...patch } : block) }
      : current)
  }

  function addBlock(type: NoteBlockType) {
    setDraft((current) => current ? { ...current, blocks: [...current.blocks, newBlock(type)] } : current)
  }

  function removeBlock(id: string) {
    setDraft((current) => current
      ? { ...current, blocks: current.blocks.filter((block) => block.id !== id) }
      : current)
  }

  async function uploadImage(blockId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 1.5 * 1024 * 1024) {
      setError('Image is too large. Use an image under 1.5 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => updateBlock(blockId, { content: String(reader.result ?? '') })
    reader.readAsDataURL(file)
  }

  async function save() {
    if (!draft) return
    if (!draft.title.trim()) { setError('Give the note a title.'); return }
    if (!draft.verified) { setError('Review and verify the note before saving.'); return }
    if (draft.blocks.some((block) => !block.content.trim())) {
      setError('Fill in or remove empty blocks.')
      return
    }
    setError(null)
    await storeNote({ ...draft, title: draft.title.trim() })
    setDraft(null)
  }

  const breadcrumb = (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <select
        className="input max-w-full !w-auto !py-1.5 !text-xs"
        value={programId}
        onChange={(event) => changeProgram(event.target.value as ProgramId)}
      >
        {availablePrograms.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
      </select>
      {level.kind !== 'subjects' && (
        <>
          <span className="text-muted">/</span>
          <button
            type="button"
            className="btn btn-ghost !text-xs"
            onClick={() => setLevel({ kind: 'subjects' })}
          >
            <Folder size={14} /> {catalog.subjects.find((item) => item.id === activeSubjectId)?.name}
          </button>
        </>
      )}
      {level.kind === 'notes' && (
        <>
          <span className="text-muted">/</span>
          <button
            type="button"
            className="btn btn-ghost !text-xs"
            onClick={() => setLevel({ kind: 'topics', subjectId: activeSubjectId })}
          >
            <Folder size={14} /> {catalog.topics.find((item) => item.id === activeTopicId)?.name ?? 'Topic'}
          </button>
        </>
      )}
      {level.kind !== 'subjects' && (
        <button
          type="button"
          className="btn btn-secondary ml-auto !text-xs"
          onClick={() => setLevel(level.kind === 'notes'
            ? { kind: 'topics', subjectId: activeSubjectId }
            : { kind: 'subjects' })}
        >
          <ArrowLeft size={14} /> Back
        </button>
      )}
    </div>
  )

  if (error) {
    return (
      <div>
        {breadcrumb}
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-500/10 dark:text-rose-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
          <button type="button" className="ml-auto font-bold underline" onClick={() => setError(null)}>Dismiss</button>
        </div>
        {draft && <NoteEditor
          draft={draft}
          onDraft={updateDraft}
          onBlock={updateBlock}
          onAdd={addBlock}
          onRemove={removeBlock}
          onUpload={uploadImage}
          onSave={save}
          onCancel={() => setDraft(null)}
        />}
      </div>
    )
  }

  return (
    <div>
      {breadcrumb}

      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
          <Check size={16} className="mt-0.5 shrink-0" /> {notice}
          <button type="button" className="ml-auto font-bold underline" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      {draft ? (
        <NoteEditor
          draft={draft}
          onDraft={updateDraft}
          onBlock={updateBlock}
          onAdd={addBlock}
          onRemove={removeBlock}
          onUpload={uploadImage}
          onSave={save}
          onCancel={() => setDraft(null)}
        />
      ) : level.kind === 'subjects' ? (
        <div>
          <h2 className="heading mb-4 text-lg">Subject folders</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {subjects.map((subject) => (
              <button
                key={subject.id}
                type="button"
                onClick={() => setLevel({ kind: 'topics', subjectId: subject.id })}
                className="card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
                  <FolderOpen size={24} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{subject.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {catalog.topics.filter((item) => item.subjectId === subject.id).length} topics · {subjectNoteCount(subject.id)} notes
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : level.kind === 'topics' ? (
        <div>
          <h2 className="heading mb-4 text-lg">Topic folders</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setLevel({ kind: 'notes', subjectId: activeSubjectId, topicId: item.id })
                  setLabelFilter('all')
                }}
                className="card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-300"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <Folder size={24} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{item.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{topicNoteCount(item.id)} notes</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-primary !text-xs"
              onClick={() => void fetchConcepts()}
              disabled={busy || (noteSource.length === 0 && activeReferences.length === 0)}
            >
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <WandSparkles size={14} />}
              {busy ? 'Fetching concepts…' : activeReferences.length > 0 ? 'Fetch summary notes' : 'Fetch concepts from bank'}
            </button>
            <SourceTextbookStatus matchedCount={activeReferences.length} />
            <button type="button" className="btn btn-secondary !text-xs" onClick={startBlank}>
              <Plus size={14} /> New note
            </button>
            <Badge tone="neutral">{noteSource.length} bank/card sources</Badge>
            {activeReferences.length > 0 && <Badge tone="brand">{activeReferences.length} textbook{activeReferences.length === 1 ? '' : 's'} (70%) + 30% AI</Badge>}
          </div>

          {usedLabels.length > 0 && (
            <label className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-[0.7rem] font-semibold text-muted">Filter by label:</span>
              <LabelFilterDropdown value={labelFilter} options={labelOptions} onChange={setLabelFilter} />
            </label>
          )}

          {categoryNotes.length === 0 ? (
            <EmptyState icon="📝" title="No notes in this topic" description="Fetch concepts from the question bank or create a blank note." />
          ) : (
            <div className="mx-auto max-w-2xl space-y-4">
              {categoryNotes.map((note) => {
                const frameColor = note.label ? note.labelColor : undefined

                const images = note.blocks.filter((block) => block.type === 'image')
                const contentBlocks = note.blocks.filter((block) => block.type !== 'image')

                const body = (
                  <div>
                    {images.map((block, imageIndex) => {
                      const width = block.imageWidth ?? 220
                      const height = block.imageHeight ?? 160
                      const align = block.imageAlign ?? 'right'
                      // On phones, keep images stacked above text so wrapping never breaks.
                      const floatClass = align === 'left'
                        ? 'mx-auto mb-3 md:float-left md:mr-4 md:ml-0'
                        : align === 'right'
                          ? 'mx-auto mb-3 md:float-right md:ml-4 md:mr-0'
                          : 'mx-auto mb-3'
                      return (
                        <div
                          key={block.id}
                          style={{ width: '100%', maxWidth: width, aspectRatio: `${width} / ${height}` }}
                          className={floatClass}
                          data-image-order={imageIndex + 1}
                        >
                          {block.content.startsWith('data:image/') || /^https?:\/\//.test(block.content) ? (
                            <button
                              type="button"
                              onClick={() => setLightbox({ src: block.content, caption: block.caption })}
                              className="flex size-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2 transition hover:border-brand-400"
                              title="Click to view full image"
                            >
                              <img src={block.content} alt={block.caption || 'Note image'} className="h-full w-full object-contain" />
                            </button>
                          ) : (
                            <div className="flex size-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2">
                              <FileImage size={28} className="text-muted" />
                            </div>
                          )}
                          {block.caption && (
                            <p
                              className="mt-1 whitespace-pre-wrap break-words text-[0.7rem] leading-relaxed text-muted"
                              dangerouslySetInnerHTML={{ __html: formatCaption(block.caption) }}
                            />
                          )}
                        </div>
                      )
                    })}

                    <div className="space-y-3">
                      {contentBlocks.map((block) => block.type === 'equation' ? (
                        <div key={block.id} className="scrollbar-thin overflow-x-auto rounded-lg bg-surface-2 p-3">
                          <div
                            className="min-w-max text-sm"
                            dangerouslySetInnerHTML={{ __html: renderFormula(block.content) }}
                          />
                          {visibleCaption(block) && (
                            <p
                              className="mt-2 whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-muted"
                              dangerouslySetInnerHTML={{ __html: formatCaption(visibleCaption(block)) }}
                            />
                          )}
                        </div>
                      ) : (
                        <div key={block.id}>
                          <p className={cn(
                            'whitespace-pre-wrap break-words leading-relaxed text-ink/90',
                            block.heading || block.content.trim() === note.title || block.content.trim() === note.label
                              ? 'text-sm font-bold'
                              : 'text-sm',
                          )}>
                            {block.content}
                          </p>
                          {visibleCaption(block) && (
                            <p
                              className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted"
                              dangerouslySetInnerHTML={{ __html: formatCaption(visibleCaption(block)) }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="clear-both" />
                  </div>
                )

                return (
                  <article
                    key={note.id}
                    draggable={labelFilter === 'all'}
                    onDragStart={() => setDraggingId(note.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      if (draggingId) void moveNote(draggingId, note.id)
                      setDraggingId(null)
                    }}
                    onDragEnd={() => setDraggingId(null)}
                    className={cn(
                      'card cursor-grab overflow-hidden transition active:cursor-grabbing',
                      frameColor && 'border-4',
                      draggingId === note.id && 'opacity-50 ring-2 ring-brand-400',
                    )}
                    style={frameColor ? { borderColor: frameColor } : undefined}
                  >
                    <div className="border-b border-line px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {note.label && (
                          <span
                            className="inline-flex max-w-[9rem] items-center gap-1 truncate rounded-full border-2 px-2 py-0.5 text-[0.65rem] font-bold"
                            style={{ borderColor: note.labelColor, color: note.labelColor }}
                            title={note.label}
                          >
                            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: note.labelColor }} />
                            <span className="truncate">{note.label}</span>
                          </span>
                        )}
                        <Badge tone={note.verified ? 'success' : 'warning'}>
                          {note.verified ? <Check size={11} /> : null} {note.verified ? 'Verified' : 'Unverified'}
                        </Badge>
                        {!note.verified && (
                          <button
                            type="button"
                            className="btn btn-secondary !px-2 !py-1 !text-[0.65rem]"
                            onClick={() => void storeNote({ ...note, verified: true })}
                            title="Mark this concept as verified"
                          >
                            <Check size={12} /> Verify
                          </button>
                        )}
                        <Badge tone="neutral">{note.source}</Badge>
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          onClick={() => setDraft(note)}
                          title="Edit note"
                        >
                          <Type size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost size-7 !px-0"
                          onClick={() => void removeNote(note.id)}
                          title="Delete note"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <h3 className="heading mt-2 text-left text-base leading-snug">{note.title}</h3>
                    </div>

                    <div className="p-4 sm:p-5">
                      {body}
                      <div className="clear-both" />
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
          role="presentation"
        >
          <div
            className="max-h-full w-full max-w-4xl rounded-2xl border border-white/15 bg-surface p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-semibold text-ink">{lightbox.caption || 'Note image'}</p>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="btn btn-secondary !px-3 !py-1.5 !text-xs"
              >
                <X size={15} /> Close
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto rounded-xl bg-bg-soft p-3">
              <img
                src={lightbox.src}
                alt={lightbox.caption || 'Note image'}
                className="max-h-[70vh] max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface NoteEditorProps {
  draft: StudyNote
  onDraft: (patch: Partial<StudyNote>) => void
  onBlock: (id: string, patch: Partial<NoteBlock>) => void
  onAdd: (type: NoteBlockType) => void
  onRemove: (id: string) => void
  onUpload: (id: string, event: ChangeEvent<HTMLInputElement>) => void
  onSave: () => void
  onCancel: () => void
}

/** Stable top-level component so typing does not remount the fields. */
function NoteEditor({
  draft,
  onDraft,
  onBlock,
  onAdd,
  onRemove,
  onUpload,
  onSave,
  onCancel,
}: NoteEditorProps) {
  const [draggedBlock, setDraggedBlock] = useState<string | null>(null)
  const contentBlocks = draft.blocks.filter((block) => block.type !== 'image')
  const imageBlocks = draft.blocks.filter((block) => block.type === 'image')

  function moveBlock(draggedId: string, targetId: string) {
    if (draggedId === targetId) return
    const ids = draft.blocks.map((block) => block.id)
    const from = ids.indexOf(draggedId)
    const to = ids.indexOf(targetId)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ...ids.splice(from, 1))
    const byId = new Map(draft.blocks.map((block) => [block.id, block]))
    onDraft({ blocks: ids.map((id) => byId.get(id)!).filter(Boolean) })
  }

  /** Reorders only the image slots so remaining images fill deleted gaps tightly. */
  function moveImage(draggedId: string, targetId: string) {
    if (draggedId === targetId) return
    const slots = draft.blocks
      .map((block, index) => (block.type === 'image' ? index : -1))
      .filter((index) => index >= 0)
    const ids = slots.map((index) => draft.blocks[index].id)
    const from = ids.indexOf(draggedId)
    const to = ids.indexOf(targetId)
    if (from === -1 || to === -1) return
    ids.splice(to, 0, ...ids.splice(from, 1))
    const byId = new Map(draft.blocks.map((block) => [block.id, block]))
    const next = [...draft.blocks]
    slots.forEach((slot, position) => {
      const block = byId.get(ids[position])
      if (block) next[slot] = block
    })
    onDraft({ blocks: next })
  }

  function blockField(block: NoteBlock) {
    const isEquation = block.type === 'equation'
    return (
      <div
        key={block.id}
        draggable
        onDragStart={() => setDraggedBlock(block.id)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => {
          if (draggedBlock) moveBlock(draggedBlock, block.id)
          setDraggedBlock(null)
        }}
        onDragEnd={() => setDraggedBlock(null)}
        className={cn(
          'rounded-lg border border-line bg-surface-2 p-3',
          draggedBlock === block.id && 'opacity-50 ring-2 ring-brand-400',
        )}
      >
        <div className="mb-2 flex items-center gap-2">
          <GripVertical size={14} className="cursor-grab text-muted active:cursor-grabbing" />
          {isEquation ? <Sigma size={14} className="text-brand-500" /> : <Type size={14} className="text-brand-500" />}
          <span className="text-[0.7rem] font-semibold capitalize">{block.type}</span>
          <button type="button" className="btn btn-ghost ml-auto size-6 !px-0" onClick={() => onRemove(block.id)} title="Remove block">
            <Trash2 size={12} />
          </button>
        </div>
        {isEquation ? (
          <Suspense fallback={<div className="input min-h-20 animate-pulse" />}>
            <EquationEditor
              value={block.content}
              onChange={(next) => onBlock(block.id, { content: next })}
            />
          </Suspense>
        ) : (
          <textarea
            className="input min-h-16 resize-y"
            value={block.content}
            onChange={(event) => onBlock(block.id, { content: event.target.value })}
            placeholder="Concept or explanation…"
          />
        )}
        <textarea
          className="input mt-2 min-h-12 resize-y !py-1.5 !text-xs"
          value={visibleCaption(block)}
          onChange={(event) => onBlock(block.id, { caption: event.target.value })}
          placeholder="Caption / explanation (multi-line)…"
        />
      </div>
    )
  }

  return (
    <section
      className={cn('card overflow-hidden', draft.label && 'border-4')}
      style={draft.label ? { borderColor: draft.labelColor } : undefined}
    >
      <div className="grid min-w-0 md:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge tone={draft.source === 'generated' ? 'brand' : 'neutral'}>
              <Sparkles size={11} /> {draft.source === 'generated' ? 'AI fetched' : 'Manual'}
            </Badge>
            {draft.source === 'generated' && (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={draft.verified}
                  onChange={(event) => onDraft({ verified: event.target.checked })}
                  className="size-4 accent-brand-600"
                />
                I verified this content
              </label>
            )}
          </div>
          <input
            className="input mb-3 !text-base !font-semibold"
            value={draft.title}
            onChange={(event) => onDraft({ title: event.target.value })}
            placeholder="Note title"
          />

          <div className="mb-4 rounded-lg border border-line bg-surface-2 p-3">
            <p className="mb-1.5 text-[0.7rem] font-semibold text-muted">Label / subtopic tag</p>
            <input
              className="input !py-1.5 !text-xs"
              value={draft.label ?? ''}
              onChange={(event) => onDraft({ label: event.target.value })}
              placeholder="e.g. Wave propagation"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[0.65rem] text-muted">Colour</span>
              {LABEL_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => onDraft({ labelColor: color })}
                  className={cn(
                    'size-6 rounded-full border-2 transition',
                    (draft.labelColor ?? LABEL_COLORS[0]) === color ? 'border-ink' : 'border-transparent',
                  )}
                  style={{ backgroundColor: color }}
                  title={`Use ${color}`}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">
                Content · drag to reorder
              </p>
              <div className="flex gap-1">
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('text')}>
                  <Plus size={12} /> Text
                </button>
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('equation')}>
                  <Sigma size={12} /> Formula
                </button>
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('image')}>
                  <FileImage size={12} /> Image
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {contentBlocks.length === 0
                ? <p className="text-xs text-muted">No content blocks yet.</p>
                : contentBlocks.map((block) => blockField(block))}
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-line pt-4">
            <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
            <button type="button" className="btn btn-primary ml-auto" onClick={onSave} disabled={!draft.verified}>
              <Check size={15} /> Save note
            </button>
          </div>
        </div>

        <div className="min-w-0 border-t border-line bg-surface-2 p-4 sm:p-5 md:border-l md:border-t-0">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">Images</p>
            <button type="button" className="btn btn-ghost !text-xs" onClick={() => onAdd('image')}>
              <Plus size={12} /> Add image
            </button>
          </div>
          {imageBlocks.length === 0 ? (
            <p className="text-xs text-muted">No image blocks. Add one if a diagram helps.</p>
          ) : (
            <div className="space-y-3">
              {imageBlocks.map((block) => (
                <div
                  key={block.id}
                  draggable
                  onDragStart={() => setDraggedBlock(block.id)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (draggedBlock) moveImage(draggedBlock, block.id)
                    setDraggedBlock(null)
                  }}
                  onDragEnd={() => setDraggedBlock(null)}
                  className={cn(
                    'rounded-lg border border-line bg-surface p-3',
                    draggedBlock === block.id && 'opacity-50 ring-2 ring-brand-400',
                  )}
                >
                  <div className="mb-2 flex items-center gap-2">
                    <GripVertical size={14} className="cursor-grab text-muted active:cursor-grabbing" />
                    <FileImage size={14} className="text-brand-500" />
                    <span className="text-[0.7rem] font-semibold">Image</span>
                    <button type="button" className="btn btn-ghost ml-auto size-6 !px-0" onClick={() => onRemove(block.id)} title="Remove image">
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(event) => onUpload(block.id, event)}
                    className="input !py-1.5 !text-xs"
                  />
                  <input
                    className="input mt-2 !py-1.5 !text-xs"
                    value={block.content.startsWith('data:') ? '' : block.content}
                    onChange={(event) => onBlock(block.id, { content: event.target.value })}
                    placeholder="Or paste an image URL / description"
                  />
                  {(block.content.startsWith('data:image/') || /^https?:\/\//.test(block.content)) && (
                    <img
                      src={block.content}
                      alt={block.caption || 'Note image'}
                      style={{
                        width: Math.min(block.imageWidth ?? 220, 600),
                        height: block.imageHeight ?? 160,
                      }}
                      className={cn(
                        'mt-2 rounded-lg border border-line object-contain',
                        (block.imageAlign ?? 'center') === 'center' && 'mx-auto',
                        block.imageAlign === 'left' && 'mr-auto',
                        block.imageAlign === 'right' && 'ml-auto',
                      )}
                    />
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-0.5 block text-[0.6rem] text-muted">Width (px)</span>
                      <input
                        type="number"
                        min={80}
                        max={600}
                        className="input !py-1 !text-xs"
                        value={block.imageWidth ?? 220}
                        onChange={(event) => onBlock(block.id, { imageWidth: Number(event.target.value) || 220 })}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-0.5 block text-[0.6rem] text-muted">Height (px)</span>
                      <input
                        type="number"
                        min={60}
                        max={360}
                        className="input !py-1 !text-xs"
                        value={block.imageHeight ?? 160}
                        onChange={(event) => onBlock(block.id, { imageHeight: Number(event.target.value) || 160 })}
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex items-center gap-1">
                    <span className="mr-1 text-[0.6rem] text-muted">Position</span>
                    {(['left', 'center', 'right'] as const).map((align) => (
                      <button
                        key={align}
                        type="button"
                        onClick={() => onBlock(block.id, { imageAlign: align })}
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-[0.65rem] font-semibold capitalize',
                          (block.imageAlign ?? 'center') === align
                            ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/10'
                            : 'border-line bg-surface-2 text-muted',
                        )}
                      >
                        {align}
                      </button>
                    ))}
                  </div>
                  <textarea
                    className="input mt-2 min-h-12 resize-y !py-1 !text-xs"
                    value={block.caption ?? ''}
                    onChange={(event) => onBlock(block.id, { caption: event.target.value })}
                    placeholder="Caption / explanation (multi-line)…"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
