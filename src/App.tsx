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
  return (
    <div className="grid min-h-screen place-items-center bg-white">
      <img
        src="/images/studdi favicon.png"
        alt="Studdi"
        className="size-40 rounded-[2rem] object-contain shadow-[0_18px_50px_-12px_rgba(99,102,241,0.35)] sm:size-48"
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
