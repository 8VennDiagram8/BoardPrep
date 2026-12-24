import {
  ArrowRight,
  BarChart3,
  BellRing,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  Layers3,
  NotebookPen,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Timer,
  Trophy,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { accentStyles } from '../components/ui'
import { seedCatalog } from '../data/seed'

const features = [
  {
    icon: Target,
    title: 'Practice drills',
    description: 'Focus on one or several topics, choose 10–100 questions, and lock in answers with instant feedback.',
    tone: 'brand',
  },
  {
    icon: Trophy,
    title: 'Timed mock exams',
    description: 'Simulate the real board exam with configurable durations and a results breakdown per topic.',
    tone: 'amber',
  },
  {
    icon: Layers3,
    title: 'Flashcards',
    description: 'Conceptual review decks you can generate or write yourself to retain key principles fast.',
    tone: 'violet',
  },
  {
    icon: NotebookPen,
    title: 'Rich notes',
    description: 'Folder-based notes with a math equation editor, images, captions and color-coded labels.',
    tone: 'cyan',
  },
  {
    icon: CalendarDays,
    title: 'Organize',
    description: 'A month calendar with to-dos, events & activities, study sessions and board exam dates in one view.',
    tone: 'emerald',
  },
  {
    icon: Timer,
    title: 'Study timer',
    description: 'Set weekly hour targets, run a focus stopwatch and see every finished session logged on your calendar.',
    tone: 'sky',
  },
  {
    icon: BarChart3,
    title: 'Progress & analytics',
    description: 'Accuracy and time trends, topic mastery achievement badges, and a full history of your work.',
    tone: 'rose',
  },
  {
    icon: BellRing,
    title: 'Smart reminders',
    description: 'Optional browser notifications for due tasks, upcoming events and your daily study nudge.',
    tone: 'indigo',
  },
] as const

const featureTones: Record<string, string> = {
  brand: 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  violet: 'bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-300',
  cyan: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300',
}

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
              <p className="text-[0.65rem] text-muted">Board Exam Reviewer</p>
            </div>
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-muted md:flex">
            <a href="#features" className="hover:text-ink">Features</a>
            <a href="#programs" className="hover:text-ink">Programs</a>
            <a href="#how-it-works" className="hover:text-ink">How it works</a>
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
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 size-96 rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="max-w-3xl">
            <span className="chip mb-6">
              <Sparkles size={13} /> Built for engineers, by engineers
            </span>
            <h1 className="heading text-4xl leading-tight sm:text-5xl lg:text-6xl">
              Pass your board exam,{' '}
              <span className="text-brand-600 dark:text-brand-400">one focused session at a time.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
              Studdi brings practice questions, mock exams, flashcards, smart notes, a study timer and
              a progress dashboard together — so you can plan, study and measure your readiness in one place.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/auth?mode=signup" className="btn btn-primary !px-6 !py-3">
                Create your account <ArrowRight size={16} />
              </Link>
              <Link to="/auth" className="btn btn-secondary !px-6 !py-3">Sign in</Link>
            </div>
            <p className="mt-4 text-xs text-muted">
              Choose your program at signup · Sync across devices · Installable offline PWA
            </p>
          </div>

          <div className="mt-14 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['5', 'Engineering programs'],
              ['10–100', 'Questions per session'],
              ['24/7', 'Study timer & calendar'],
              ['Offline', 'Installable PWA'],
            ].map(([value, label]) => (
              <div key={label} className="card p-4 sm:p-5">
                <p className="heading text-2xl text-brand-600 dark:text-brand-400">{value}</p>
                <p className="mt-1 text-xs text-muted">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 max-w-2xl">
          <h2 className="heading text-3xl">Everything you need to review</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            A complete workspace that keeps your questions, notes, schedule and study hours connected.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ icon: Icon, title, description, tone }) => (
            <div key={title} className="card p-5">
              <span className={`grid size-11 place-items-center rounded-xl ${featureTones[tone]}`}>
                <Icon size={20} />
              </span>
              <h3 className="heading mt-4 text-base">{title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Programs */}
      <section id="programs" className="border-y border-line bg-surface-2/50">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="heading text-3xl">Built for your board</h2>
              <p className="mt-3 text-sm text-muted">
                Pick your program when you sign up and get a reviewer tailored to its subjects and topics.
              </p>
            </div>
            <Link to="/auth?mode=signup" className="btn btn-secondary !text-xs">
              Choose a program <ArrowRight size={14} />
            </Link>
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
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 max-w-2xl">
          <h2 className="heading text-3xl">How Studdi works</h2>
          <p className="mt-3 text-sm text-muted">Three simple steps from signup to exam-ready.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {[
            {
              step: '01',
              icon: BookOpenCheck,
              title: 'Create your account',
              description: 'Sign up with your email and select your program. Your workspace is ready immediately.',
            },
            {
              step: '02',
              icon: ClipboardList,
              title: 'Plan and study',
              description: 'Schedule tasks and events, start the study timer, drill topics, write notes and review flashcards.',
            },
            {
              step: '03',
              icon: ShieldCheck,
              title: 'Track your readiness',
              description: 'Watch accuracy and time trends, earn topic mastery badges, and fine-tune your weak areas.',
            },
          ].map(({ step, icon: Icon, title, description }) => (
            <div key={step} className="card p-6">
              <div className="flex items-center justify-between">
                <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <Icon size={20} />
                </span>
                <span className="heading text-3xl text-muted/40">{step}</span>
              </div>
              <h3 className="heading mt-5 text-lg">{title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Benefits strip */}
      <section className="border-t border-line bg-surface-2/50">
        <div className="mx-auto grid max-w-7xl gap-4 px-4 py-12 sm:grid-cols-3 sm:px-6 lg:px-8">
          {[
            [Download, 'Installable PWA', 'Add Studdi to your home screen and keep studying offline.'],
            [Smartphone, 'Works everywhere', 'A responsive layout for desktop, tablet and phone.'],
            [CheckCircle2, 'Your progress stays yours', 'Per-account storage with cloud sync when Supabase is connected.'],
          ].map(([Icon, title, description]) => {
            const ItemIcon = Icon as typeof Download
            return (
              <div key={title as string} className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <ItemIcon size={17} />
                </span>
                <div>
                  <p className="text-sm font-semibold">{title as string}</p>
                  <p className="mt-0.5 text-xs text-muted">{description as string}</p>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-600 to-cyan-600 p-8 text-white shadow-xl sm:p-12">
          <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-white/10 blur-2xl" />
          <div className="relative max-w-2xl">
            <h2 className="heading text-3xl">Ready to start your review?</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/80">
              Create your Studdi account, set your study targets and make every session count.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/auth?mode=signup" className="btn bg-white !text-brand-700 hover:bg-white/90">
                Sign up now <ArrowRight size={16} />
              </Link>
              <Link to="/auth" className="btn border border-white/30 text-white hover:bg-white/10">
                I already have an account
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line px-6 py-6 text-center text-xs text-muted">
        © {new Date().getFullYear()} Studdi · Board Exam Reviewer for Engineers
      </footer>
    </div>
  )
}
