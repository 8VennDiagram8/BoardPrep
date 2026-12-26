import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

const STORAGE_BUCKET = 'studdi-textbooks'
/** 200 MB maximum textbook PDF size. */
export const MAX_TEXTBOOK_BUCKET_BYTES = 200 * 1024 * 1024

function supabaseEnv(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return { url, serviceRoleKey }
}

/** Service-role client used to read and write textbook PDFs in Supabase Storage. */
export function storageAdminClient(): SupabaseClient | null {
  const env = supabaseEnv()
  if (!env) return null
  return createClient(env.url, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function ensureTextbookBucket(client: SupabaseClient): Promise<void> {
  const { error } = await client.storage.createBucket(STORAGE_BUCKET, {
    public: false,
    allowedMimeTypes: ['application/pdf'],
    fileSizeLimit: MAX_TEXTBOOK_BUCKET_BYTES,
  })
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw new Error(`Could not create storage bucket "${STORAGE_BUCKET}": ${error.message}`)
  }
}

/** Creates a signed upload URL so large PDFs (up to 200 MB) go straight into Supabase Storage. */
export async function createSignedTextbookUpload(
  id: string,
): Promise<{ path: string; token: string; signedUrl: string }> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const objectPath = `${id}.pdf`
  let result = await client.storage.from(STORAGE_BUCKET).createSignedUploadUrl(objectPath, {
    upsert: true,
  })
  if (result.error && /bucket not found|not found/i.test(result.error.message)) {
    await ensureTextbookBucket(client)
    result = await client.storage.from(STORAGE_BUCKET).createSignedUploadUrl(objectPath, {
      upsert: true,
    })
  }
  if (result.error || !result.data) {
    throw new Error(result.error?.message ?? 'Could not prepare textbook upload in Supabase Storage.')
  }
  return {
    path: result.data.path,
    token: result.data.token,
    signedUrl: result.data.signedUrl,
  }
}

/** Creates a short-lived signed download URL so the client can batch-digest a stored PDF without server OOM. */
export async function createSignedTextbookDownload(path: string, expiresInSeconds = 600): Promise<string> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const { data, error } = await client.storage.from(STORAGE_BUCKET).createSignedUrl(path, expiresInSeconds)
  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? 'Could not create a download URL for the stored textbook PDF.')
  }
  return data.signedUrl
}

/** Uploads a base64-encoded PDF and returns its storage path. */
export async function uploadTextbookPdf(id: string, fileData: string): Promise<{ path: string }> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const objectPath = `${id}.pdf`
  const bytes = Buffer.from(fileData, 'base64')
  let result = await client.storage.from(STORAGE_BUCKET).upload(objectPath, bytes, {
    contentType: 'application/pdf',
    upsert: true,
  })
  if (result.error && /bucket not found|not found/i.test(result.error.message)) {
    await ensureTextbookBucket(client)
    result = await client.storage.from(STORAGE_BUCKET).upload(objectPath, bytes, {
      contentType: 'application/pdf',
      upsert: true,
    })
  }
  if (result.error || !result.data?.path) {
    throw new Error(result.error?.message ?? 'Could not store the textbook PDF in storage.')
  }
  return { path: result.data.path }
}

/** Reads a stored textbook PDF from Supabase Storage and returns its bytes. */
export async function readTextbookPdf(path: string): Promise<Uint8Array> {
  const client = storageAdminClient()
  if (!client) throw new Error('Supabase storage is not configured on the server.')
  const { data, error } = await client.storage.from(STORAGE_BUCKET).download(path)
  if (error || !data) throw new Error('Could not read the stored textbook PDF from storage.')
  return new Uint8Array(await data.arrayBuffer())
}
