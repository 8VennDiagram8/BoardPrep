import type { Session } from '@supabase/supabase-js'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { createId, readLocal, removeLocal, writeLocal } from '../lib/local'
import { supabase } from '../lib/supabase'
import type { UserProfile } from '../lib/types'

interface AuthContextValue {
  user: UserProfile | null
  loading: boolean
  isDemoMode: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signUp: (email: string, password: string, name: string, programId: string) => Promise<string | null>
  signOut: () => Promise<void>
  continueAsGuest: (name?: string) => void
  updateName: (name: string) => void
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const GUEST_KEY = 'guest-profile'
const ADMIN_EMAIL = 'venjrd@gmail.com'

async function profileFromSession(session: Session | null): Promise<UserProfile | null> {
  if (!session?.user) return null
  const metadata = session.user.user_metadata ?? {}
  const email = session.user.email ?? ''
  const name =
    typeof metadata.display_name === 'string' && metadata.display_name.trim()
      ? metadata.display_name.trim()
      : email.split('@')[0]

  let programId: string | null =
    typeof metadata.program_id === 'string' ? metadata.program_id : null
  let isAdmin = email.toLowerCase() === ADMIN_EMAIL

  if (supabase) {
    const { data } = await supabase
      .from('profiles')
      .select('program_id, is_admin')
      .eq('id', session.user.id)
      .maybeSingle()
    if (data) {
      programId = data.program_id ?? programId
      isAdmin = Boolean(data.is_admin) || isAdmin
    }
  }

  return {
    id: session.user.id,
    email,
    name,
    isGuest: false,
    programId: programId as UserProfile['programId'],
    isAdmin,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(() =>
    supabase ? null : readLocal<UserProfile | null>(GUEST_KEY, null),
  )
  const [loading, setLoading] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }

    let active = true

    void supabase.auth.getSession().then(async ({ data }) => {
      const next = await profileFromSession(data.session)
      if (!active) return
      setUser(next)
      setLoading(false)
    })

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void profileFromSession(session).then((next) => {
        if (!active) return
        setUser(next)
        setLoading(false)
      })
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return 'Authentication is unavailable in demo mode.'
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error?.message ?? null
  }, [])

  const signUp = useCallback(async (email: string, password: string, name: string, programId: string) => {
    if (!supabase) return 'Authentication is unavailable in demo mode.'
    try {
      const response = await fetch('/api/send-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          name,
          programId,
          redirectTo: `${window.location.origin}/auth/callback`,
        }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        return data.error ?? 'Could not send the verification email.'
      }
      return null
    } catch {
      return 'Could not reach the verification service. Please try again.'
    }
  }, [])

  const signOut = useCallback(async () => {
    removeLocal(GUEST_KEY)
    if (supabase) await supabase.auth.signOut()
    setUser(null)
  }, [])

  const continueAsGuest = useCallback((name = 'Guest Engineer') => {
    const profile: UserProfile = {
      id: `guest-${createId()}`,
      email: '',
      name: name.trim() || 'Guest Engineer',
      isGuest: true,
      programId: null,
      isAdmin: false,
    }
    writeLocal(GUEST_KEY, profile)
    setUser(profile)
  }, [])

  const updateName = useCallback(
    (name: string) => {
      setUser((current) => {
        if (!current) return current
        const next = { ...current, name: name.trim() || current.name }
        if (current.isGuest) writeLocal(GUEST_KEY, next)
        return next
      })

      if (user && !user.isGuest && supabase) {
        void supabase.auth.updateUser({ data: { display_name: name } })
      }
    },
    [user],
  )

  const refreshProfile = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.auth.getSession()
    const next = await profileFromSession(data.session)
    setUser(next)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isDemoMode: !supabase,
      signIn,
      signUp,
      signOut,
      continueAsGuest,
      updateName,
      refreshProfile,
    }),
    [user, loading, signIn, signUp, signOut, continueAsGuest, updateName, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
