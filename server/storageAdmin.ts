import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

const STORAGE_BUCKET = 'studdi-textbooks'

function supabaseEnv(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return { url, serviceRoleKey }
}

/** Service-role client used to read textbook PDFs from storage. */
export function storageAdminClient(): SupabaseClient | null {
  const env = supabaseEnv()
  if (!env) return null
  return createClient(env.url, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/** Uploads a base64-encoded PDF and returns its storage path. */
export async function uploadTextbookPdf(id: string, fileData: string): Promise<{ path: string }> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const { data, error } = await client.storage.from(STORAGE_BUCKET).upload(id + '.pdf', Buffer.from(fileData, 'base64'), {
    upsert: true,
  })
  if (error || !data?.path) throw new Error('Could not store the textbook PDF in storage.')
  return { path: data.path }
}

/** Reads a stored textbook PDF from Supabase Storage and returns its bytes. */
export async function readTextbookPdf(path: string): Promise<Uint8Array> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const { data, error } = await client.storage.from(STORAGE_BUCKET).download(path)
  if (error || !data) throw new Error('Could not read the stored textbook PDF from storage.')
  return new Uint8Array(await data.arrayBuffer())
}
