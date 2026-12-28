import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AppProvider, useApp } from './context/AppContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { PresenceProvider } from './context/PresenceContext'
import { Auth } from './pages/Auth'
import { AuthCallback } from './pages/AuthCallback'
import { Feedback } from './pages/Feedback'
import { Landing } from './pages/Landing'
import { Notes } from './pages/Notes'
import { Dashboard } from './pages/Dashboard'
import { Flashcards } from './pages/Flashcards'
import { Practice } from './pages/Practice'
import { Organize } from './pages/Organize'
import { QuestionGenerator } from './pages/QuestionGenerator'
import { ProgramDetail } from './pages/ProgramDetail'
import { Programs } from './pages/Programs'
import { Progress } from './pages/Progress'
import { Results } from './pages/Results'
import { Settings } from './pages/Settings'

function LoadingScreen() {
  // Lock scrolling at the document level while the splash is visible so mobile
  // browsers cannot rubber-band or scroll past the loading screen.
  useEffect(() => {
    const root = document.documentElement
    const body = document.body
    const previous = {
      rootOverflow: root.style.overflow,
      bodyOverflow: body.style.overflow,
      rootOverscroll: root.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
      rootTouchAction: root.style.touchAction,
    }
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    root.style.overscrollBehavior = 'none'
    body.style.overscrollBehavior = 'none'
    root.style.touchAction = 'none'
    return () => {
      root.style.overflow = previous.rootOverflow
      body.style.overflow = previous.bodyOverflow
      root.style.overscrollBehavior = previous.rootOverscroll
      body.style.overscrollBehavior = previous.bodyOverscroll
      root.style.touchAction = previous.rootTouchAction
    }
  }, [])

  return (
    <div
      className="fixed inset-0 z-[100] flex h-dvh w-full touch-none select-none items-center justify-center overflow-hidden overscroll-none bg-white"
      aria-busy="true"
      aria-label="Loading Studdi"
    >
      <img
        src="/images/studdi favicon.png"
        alt="Studdi"
        className="max-h-[40dvh] size-32 rounded-[2rem] object-contain shadow-[0_18px_50px_-12px_rgba(99,102,241,0.35)] min-[420px]:size-40 sm:size-48"
      />
    </div>
  )
}

/** Landing on "/" for signed-out users; app shell with header/sidebar for signed-in users. */
function AppLayout() {
  const { user, loading: authLoading } = useAuth()
  const { loading: dataLoading } = useApp()
  const location = useLocation()
  if (authLoading || (user && dataLoading)) return <LoadingScreen />
  if (!user && location.pathname === '/') return <Landing />
  if (!user) return <Navigate to="/" replace />
  return <Layout />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppProvider>
          <PresenceProvider>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              <Route path="/auth/callback" element={<AuthCallback />} />
              <Route element={<AppLayout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/programs" element={<Programs />} />
                <Route path="/programs/:programId" element={<ProgramDetail />} />
                <Route path="/practice" element={<Practice />} />
                <Route path="/flashcards" element={<Flashcards />} />
                <Route path="/generate" element={<QuestionGenerator />} />
                <Route path="/questions" element={<QuestionGenerator />} />
                <Route path="/organize" element={<Organize />} />
                <Route path="/notes" element={<Notes />} />
                <Route path="/feedback" element={<Feedback />} />
                <Route path="/progress" element={<Progress />} />
                <Route path="/results/:attemptId" element={<Results />} />
                <Route path="/settings" element={<Settings />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </PresenceProvider>
        </AppProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
