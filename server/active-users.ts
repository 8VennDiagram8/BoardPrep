import { createClient } from '@supabase/supabase-js'

/** Distinct users with at least one session in the last 7 days. */
export async function getActiveUsers(url: string, serviceRoleKey: string): Promise<number> {
  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const { data, error } = await admin
    .from('attempts')
    .select('user_id')
    .gte('completed_at', since)

  if (error) throw error
  return new Set((data ?? []).map((row) => row.user_id as string)).size
}
