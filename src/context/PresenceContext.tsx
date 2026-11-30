import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

export interface OnlineUser {
  id: string
  name: string
  isGuest: boolean
  isAdmin?: boolean
  programId?: string | null
  onlineAt?: string
}

const PresenceContext = createContext<OnlineUser[]>([])

export function PresenceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [online, setOnline] = useState<OnlineUser[]>([])

  useEffect(() => {
    if (!user) {
      setOnline([])
      return
    }

    const self: OnlineUser = {
      id: user.id,
      name: user.name,
      isGuest: user.isGuest,
      isAdmin: user.isAdmin,
      programId: user.programId ?? null,
      onlineAt: new Date().toISOString(),
    }

    if (!supabase) {
      setOnline([self])
      return
    }

    const client = supabase
    let active = true
    const channel = client.channel('studdi-online-users', {
      config: { presence: { key: user.id } },
    })

    channel.on('presence', { event: 'sync' }, () => {
      if (!active) return
      const state = channel.presenceState<OnlineUser>()
      const users = Object.values(state)
        .flat()
        .map((entry) => ({ ...entry }))
        .filter((entry, index, list) => list.findIndex((item) => item.id === entry.id) === index)
      setOnline(users.length > 0 ? users : [self])
    })

    void channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel.track(self)
      }
    })

    return () => {
      active = false
      void channel.untrack()
      void client.removeChannel(channel)
    }
  }, [user?.id, user?.name, user?.isAdmin, user?.programId, user?.isGuest])

  return <PresenceContext.Provider value={online}>{children}</PresenceContext.Provider>
}

export function usePresence(): OnlineUser[] {
  return useContext(PresenceContext)
}
