import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface PushServerEnv {
  supabaseUrl: string
  serviceRoleKey: string
  anonKey: string
  vapidPublicKey: string
  vapidPrivateKey: string
  vapidSubject: string
  cronSecret: string
}

/** Server-side environment (never exposed to the browser). */
export function getPushServerEnv(): PushServerEnv {
  return {
    supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim(),
    serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    anonKey: (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim(),
    vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
    vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
    vapidSubject: (process.env.VAPID_SUBJECT || 'mailto:venjrd@gmail.com').trim(),
    cronSecret: (process.env.CRON_SECRET || '').trim(),
  }
}

export function isPushConfigured(): boolean {
  const env = getPushServerEnv()
  return Boolean(env.vapidPublicKey && env.vapidPrivateKey && env.supabaseUrl && env.serviceRoleKey)
}

/** Service-role client for reading subscriptions and writing delivery logs. */
export function createPushAdminClient(): SupabaseClient | null {
  const { supabaseUrl, serviceRoleKey } = getPushServerEnv()
  if (!supabaseUrl || !serviceRoleKey) return null
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** Verifies the signed-in user's access token sent by the PWA. */
export async function verifyUserAccessToken(token: string | undefined): Promise<string | null> {
  if (!token) return null
  const { supabaseUrl, anonKey } = getPushServerEnv()
  if (!supabaseUrl || !anonKey) return null
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) return null
  return data.user.id
}
