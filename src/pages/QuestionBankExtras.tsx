import { Check, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge, EmptyState } from '../components/ui'
import { useApp } from '../context/AppContext'
import { cn } from '../lib/utils'

/** Admin-only full question bank with answers and solutions. */
export function QuestionnairesPanel() {
  const { catalog, isAdmin, refreshCatalog, settings } = useApp()
  const [programFilter, setProgramFilter] = useState(() => settings.defaultProgramId ?? 'all')
  const [subjectFilter, setSubjectFilter] = useState('all')
  const [topicFilter, setTopicFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(40)

  useEffect(() => {
    setProgramFilter(settings.defaultProgramId ?? 'all')
    setSubjectFilter('all')
    setTopicFilter('all')
  }, [settings.defaultProgramId])

  useEffect(() => {
    if (isAdmin) void refreshCatalog()
  }, [isAdmin, refreshCatalog])

  const filtered = useMemo(() => {
    return catalog.questions.filter((question) => {
      if (programFilter !== 'all' && question.programId !== programFilter) return false
      if (subjectFilter !== 'all' && question.subjectId !== subjectFilter) return false
      if (topicFilter !== 'all' && question.topicId !== topicFilter) return false
      if (search.trim()) {
        const needle = search.trim().toLowerCase()
        return question.prompt.toLowerCase().includes(needle) ||
          question.explanation.toLowerCase().includes(needle)
      }
      return true
    })
  }, [catalog.questions, programFilter, subjectFilter, topicFilter, search])

  if (!isAdmin) {
    return (
      <EmptyState
        icon="🔒"
        title="Admin only"
        description="The full question bank with answers and solutions is available to the admin account."
      />
    )
  }

  const subjects = catalog.subjects.filter((item) =>
    programFilter === 'all' || item.programId === programFilter,
  )
  const topics = catalog.topics.filter((item) =>
    (subjectFilter === 'all' || item.subjectId === subjectFilter) &&
    (programFilter === 'all' || item.programId === programFilter),
  )

  return (
    <div>
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-4">
        <div className="flex w-full min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 sm:min-w-52">
          <Search size={15} className="shrink-0 text-muted" />
          <input
            className="w-full min-w-0 bg-transparent py-2 text-sm outline-none"
            placeholder="Search questions or solutions…"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setLimit(40) }}
          />
        </div>
        <select className="input min-w-0 max-w-full !w-full sm:!w-auto" value={programFilter} onChange={(event) => { setProgramFilter(event.target.value); setSubjectFilter('all'); setTopicFilter('all'); setLimit(40) }}>
          <option value="all">All programs</option>
          {catalog.programs.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
        </select>
        <select className="input min-w-0 max-w-full !w-full sm:!w-auto" value={subjectFilter} onChange={(event) => { setSubjectFilter(event.target.value); setTopicFilter('all'); setLimit(40) }}>
          <option value="all">All subjects</option>
          {subjects.map((item) => <option key={item.id} value={item.id}>{item.code}</option>)}
        </select>
        <select className="input min-w-0 max-w-full !w-full sm:!w-auto" value={topicFilter} onChange={(event) => { setTopicFilter(event.target.value); setLimit(40) }}>
          <option value="all">All topics</option>
          {topics.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <Badge tone="brand">{filtered.length} questions</Badge>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="🔍" title="No matching questions" description="Adjust the filters or search term." />
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, limit).map((question, index) => (
            <div key={question.id} className="card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="chip">#{index + 1}</span>
                <Badge tone="neutral">{catalog.programs.find((p) => p.id === question.programId)?.code}</Badge>
                <Badge tone="neutral">{catalog.subjects.find((s) => s.id === question.subjectId)?.code}</Badge>
                <Badge tone="neutral">{catalog.topics.find((t) => t.id === question.topicId)?.name}</Badge>
                <Badge tone={question.source === 'seed' ? 'brand' : 'success'}>
                  {question.source ?? 'seed'}
                </Badge>
              </div>
              <p className="text-sm font-semibold leading-relaxed">{question.prompt}</p>
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {question.options.map((option, optionIndex) => (
                  <div
                    key={optionIndex}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs',
                      optionIndex === question.answerIndex
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
                        : 'border-line bg-surface-2 text-muted',
                    )}
                  >
                    <strong>{String.fromCharCode(65 + optionIndex)}.</strong> {option}
                    {optionIndex === question.answerIndex && <Check size={13} className="ml-1 inline" />}
                  </div>
                ))}
              </div>
              <p className="mt-3 rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-muted">
                <strong className="text-ink">Solution: </strong>{question.explanation}
              </p>
            </div>
          ))}
          {filtered.length > limit && (
            <button type="button" className="btn btn-secondary w-full" onClick={() => setLimit((value) => value + 40)}>
              Show more ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  )
}
