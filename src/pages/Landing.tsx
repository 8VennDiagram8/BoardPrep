import {
  ArrowRight,
  BarChart3,
  BellRing,
  BookOpenCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Layers3,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { accentStyles } from '../components/ui'
import { seedCatalog } from '../data/seed'

const benefits = [
  {
    icon: Target,
    title: 'Practice with purpose',
    description: 'Drill the exact topics you need, from 10 quick questions to a full 100-item set. Lock in your answers and learn from every explanation.',
    tone: 'brand',
    tag: 'Practice',
  },
  {
    icon: Trophy,
    title: 'Walk in ready for exam day',
    description: 'Timed mock exams build stamina and pace under real pressure, then show you exactly where you lost points.',
    tone: 'amber',
    tag: 'Mock exams',
  },
  {
    icon: Layers3,
    title: 'Remember more in less time',
    description: 'Conceptual flashcards turn dense principles into fast recall — perfect for the commute or a last review before bed.',
    tone: 'violet',
    tag: 'Flashcards',
  },
  {
    icon: NotebookPen,
    title: 'Notes that work for technical subjects',
    description: 'Organize notes by subject and topic, write equations with a built-in math editor, and attach images with captions.',
    tone: 'cyan',
    tag: 'Smart notes',
  },
  {
    icon: CalendarDays,
    title: 'A plan you can see',
    description: 'Put tasks, events, exam dates and completed study sessions on one calendar so nothing sneaks up on you.',
    tone: 'emerald',
    tag: 'Organize',
  },
  {
    icon: Timer,
    title: 'Turn study hours into a habit',
    description: 'Set weekly hour targets, start the focus stopwatch, and watch every finished session build your streak.',
    tone: 'sky',
    tag: 'Study timer',
  },
  {
    icon: BarChart3,
    title: 'Know exactly where you stand',
    description: 'Accuracy trends, study time trends and topic mastery badges turn your effort into a clear, honest picture of readiness.',
    tone: 'rose',
    tag: 'Progress',
  },
  {
    icon: BellRing,
    title: 'Stay on track without chasing reminders',
    description: 'Optional nudges for due tasks, upcoming events and your daily study time keep your routine alive.',
    tone: 'indigo',
    tag: 'Reminders',
  },
] as const

const toneClasses: Record<string, string> = {
  brand: 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  violet: 'bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-300',
  cyan: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300',
}

const promises = [
  'No scattered PDFs, spreadsheets and notes — everything in one workspace.',
  'Questions and topics aligned to the exam program you choose.',
  'Instant clarity on your weak topics so every hour counts.',
  'A study routine you can actually sustain, built around your schedule.',
]

export function Landing() {
  return (
    <div className="min-h-screen bg-bg text-ink">
      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-3">
            <img src="/images/studdi favicon.png" alt="Studdi" className="size-10 rounded-xl object-cover" />
            <div>
              <p className="heading text-lg leading-none">Studdi</p>
              <p className="text-[0.65rem] text-muted">Exam Reviewer</p>
            </div>
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-muted md:flex">
            <a href="#why-studdi" className="hover:text-ink">Why Studdi</a>
            <a href="#features" className="hover:text-ink">Features</a>
            <a href="#programs" className="hover:text-ink">Programs</a>
            <a href="#start" className="hover:text-ink">Get started</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/auth" className="btn btn-secondary !text-xs sm:!text-sm">Sign in</Link>
            <Link to="/auth?mode=signup" className="btn btn-primary !text-xs sm:!text-sm">
              Sign up <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-line">
        <div className="pointer-events-none absolute -right-24 -top-24 size-[26rem] rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 left-0 size-[26rem] rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8 lg:py-28">
          <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
            <div>
              <span className="chip mb-6">
                <Sparkles size={13} /> Your exam deserves a real study system
              </span>
              <h1 className="heading text-4xl leading-[1.1] sm:text-5xl lg:text-6xl">
                Stop guessing what to study.{' '}
                <span className="text-brand-600 dark:text-brand-400">Start passing with a plan.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
                Studdi is the all-in-one reviewer for licensing and certification exams. Practice the right
                questions, track every study hour, organize your schedule and see your readiness grow —
                all in one focused workspace built for every learner who wants to pass.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link to="/auth?mode=signup" className="btn btn-primary !px-7 !py-3.5 !text-sm">
                  Start studying free <ArrowRight size={17} />
                </Link>
                <Link to="/auth" className="btn btn-secondary !px-6 !py-3.5 !text-sm">Sign in</Link>
              </div>
              <p className="mt-4 text-xs text-muted">
                Pick your program at signup · No credit card needed · Your progress stays yours
              </p>
              <div className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-muted">
                {['ECELE', 'ECTLE', 'CELE', 'MELE', 'REELE'].map((code) => (
                  <span key={code} className="flex items-center gap-1.5">
                    <Check size={14} className="text-emerald-500" /> {code}
                  </span>
                ))}
              </div>
            </div>

            {/* Value preview card */}
            <div className="relative">
              <div className="pointer-events-none absolute -inset-4 rounded-3xl bg-gradient-to-tr from-brand-500/20 to-cyan-400/20 blur-2xl" />
              <div className="card relative p-6 shadow-xl sm:p-8">
                <div className="flex items-center justify-between">
                  <span className="chip"><TrendingUp size={13} /> Readiness snapshot</span>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">+ this week</span>
                </div>
                <h3 className="heading mt-6 text-xl">Everything in one place</h3>
                <p className="mt-1.5 text-xs text-muted">See how your study time, accuracy and schedule connect.</p>
                <div className="mt-6 space-y-3">
                  {[
                    [Target, 'Topic practice', 'Focus on weak areas first', 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300'],
                    [Timer, 'Study timer', 'Make every hour count', 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300'],
                    [CalendarDays, 'Your schedule', 'Tasks, events & exam countdown', 'bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-300'],
                    [BarChart3, 'Progress analytics', 'Trends & mastery badges', 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'],
                  ].map(([Icon, title, subtitle, tone]) => {
                    const ItemIcon = Icon as typeof Target
                    return (
                      <div key={title as string} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 p-3">
                        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${tone as string}`}>
                          <ItemIcon size={18} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{title as string}</p>
                          <p className="text-[0.7rem] text-muted">{subtitle as string}</p>
                        </div>
                        <CheckCircle2 size={16} className="ml-auto shrink-0 text-emerald-500" />
                      </div>
                    )
                  })}
                </div>
                <Link to="/auth?mode=signup" className="btn btn-primary mt-6 w-full !text-sm">
                  Build my study plan <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why Studdi */}
      <section id="why-studdi" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-brand-600 dark:text-brand-400">
              Why Studdi
            </span>
            <h2 className="heading mt-3 text-3xl sm:text-4xl">
              Built to turn effort into exam-day confidence.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">
              Most reviewers give you a pile of questions and leave the planning to you. Studdi
              connects what you study, when you study and how well you perform — so you always know
              your next best move.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {promises.map((text) => (
              <div key={text} className="card flex items-start gap-3 p-4">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Check size={15} strokeWidth={3} />
                </span>
                <p className="text-sm leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-y border-line bg-surface-2/50">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <span className="text-xs font-bold uppercase tracking-widest text-brand-600 dark:text-brand-400">
                Everything included
              </span>
              <h2 className="heading mt-3 text-3xl sm:text-4xl">One workspace for the whole journey</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                From your first diagnostic drill to your final mock exam, every tool works together.
              </p>
            </div>
            <Link to="/auth?mode=signup" className="btn btn-primary !text-xs">
              Get started <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {benefits.map(({ icon: Icon, title, description, tone, tag }) => (
              <div key={title} className="card p-5 transition hover:border-brand-300">
                <div className="flex items-center justify-between gap-2">
                  <span className={`grid size-11 place-items-center rounded-xl ${toneClasses[tone]}`}>
                    <Icon size={20} />
                  </span>
                  <span className="text-[0.6rem] font-bold uppercase tracking-wider text-muted/70">{tag}</span>
                </div>
                <h3 className="heading mt-4 text-base">{title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Programs */}
      <section id="programs" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 max-w-2xl">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-600 dark:text-brand-400">
            Made for your exam
          </span>
          <h2 className="heading mt-3 text-3xl sm:text-4xl">Choose your program. Own your preparation.</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Your account is tailored to the exam you’re taking, with the right subjects, topics and
            question mix from day one.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {seedCatalog.programs.map((program) => {
            const styles = accentStyles[program.accent]
            return (
              <div key={program.id} className="card p-5">
                <span className={`grid size-11 place-items-center rounded-xl text-xl ${styles.tile}`}>
                  {program.glyph}
                </span>
                <p className={`mt-4 text-xs font-bold tracking-wider ${styles.text}`}>{program.code}</p>
                <p className="mt-1 text-sm font-semibold leading-snug">{program.shortName}</p>
                <p className="mt-2 line-clamp-2 text-[0.7rem] text-muted">{program.name}</p>
              </div>
            )
          })}
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-line bg-surface-2/50">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="mb-10 max-w-2xl">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-600 dark:text-brand-400">
              How it works
            </span>
            <h2 className="heading mt-3 text-3xl sm:text-4xl">Three steps to a stronger review</h2>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {[
              {
                step: '01',
                icon: BookOpenCheck,
                title: 'Set up your workspace',
                description: 'Create your account, pick your program and set your exam date to see the countdown.',
              },
              {
                step: '02',
                icon: ClipboardList,
                title: 'Study with intention',
                description: 'Schedule tasks and events, run your study timer, drill topics, take notes and review flashcards.',
              },
              {
                step: '03',
                icon: ShieldCheck,
                title: 'Measure and improve',
                description: 'Follow your accuracy and time trends, unlock topic mastery badges and target what still needs work.',
              },
            ].map(({ step, icon: Icon, title, description }) => (
              <div key={step} className="card p-6">
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                    <Icon size={20} />
                  </span>
                  <span className="heading text-3xl text-muted/35">{step}</span>
                </div>
                <h3 className="heading mt-5 text-lg">{title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section id="start" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-cyan-600 p-8 text-white shadow-2xl sm:p-14">
          <div className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-28 right-40 size-72 rounded-full bg-cyan-300/20 blur-3xl" />
          <div className="relative max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold">
              <Sparkles size={12} /> Your next chapter starts here
            </span>
            <h2 className="heading mt-6 text-3xl sm:text-4xl">The exam is coming. Be ready for it.</h2>
            <p className="mt-4 text-sm leading-relaxed text-white/85 sm:text-base">
              Join learners who study with a plan, track every hour and walk into exam day
              knowing they put in the work. Create your Studdi account today.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/auth?mode=signup" className="btn bg-white !text-brand-700 hover:bg-white/90">
                Create my account <ArrowRight size={16} />
              </Link>
              <Link to="/auth" className="btn border border-white/30 text-white hover:bg-white/10">
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line px-6 py-8 text-center text-xs text-muted">
        <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>Questions or feedback? Contact us at</span>
          <a
            href="mailto:studdi.official@gmail.com"
            className="font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            studdi.official@gmail.com
          </a>
        </p>
        <p className="mt-2">
          © {new Date().getFullYear()} Studdi · Study with purpose. Your progress stays yours.
        </p>
      </footer>
    </div>
  )
}
