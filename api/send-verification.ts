import { resolveFromEmail } from '../server/resend.ts'
import { sendSignupVerification, type SignupInput } from '../server/signup.ts'

interface RequestLike {
  method?: string
  body?: Partial<SignupInput> | null
}

interface ResponseLike {
  status: (code: number) => ResponseLike
  json: (body: unknown) => void
}

function validUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const env = {
    supabaseUrl: process.env.SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    resendApiKey: process.env.RESEND_API_KEY,
    fromEmail: process.env.RESEND_FROM_EMAIL ?? 'Studdi <onboarding@resend.dev>',
  }
  if (!env.supabaseUrl || !env.serviceRoleKey || !env.resendApiKey) {
    return res.status(500).json({
      error: 'Email verification is not configured on the server. Contact the administrator.',
    })
  }

  let fromEmail: string
  try {
    fromEmail = resolveFromEmail(env.fromEmail)
  } catch (cause) {
    return res.status(500).json({ error: cause instanceof Error ? cause.message : 'Invalid sender email.' })
  }

  const config = {
    supabaseUrl: env.supabaseUrl,
    serviceRoleKey: env.serviceRoleKey,
    resendApiKey: env.resendApiKey,
    fromEmail,
  }

  const body = req.body ?? {}
  const email = body.email?.trim() ?? ''
  const password = body.password ?? ''
  const name = body.name?.trim() ?? ''

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' })
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' })
  }
  if (!validUrl(body.redirectTo)) {
    return res.status(400).json({ error: 'A valid redirect URL is required.' })
  }

  try {
    await sendSignupVerification(
      { email, password, name: name || email.split('@')[0], redirectTo: body.redirectTo },
      config,
    )
    return res.status(200).json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not send the verification email.'
    if (/from field|invalid `?from`?|verify (your )?domain/i.test(message)) {
      return res.status(500).json({
        error: 'RESEND_FROM_EMAIL is invalid or its domain is not verified in Resend.',
      })
    }
    const status = /already registered|already exists|duplicate/i.test(message) ? 409 : 502
    return res.status(status).json({ error: message })
  }
}
