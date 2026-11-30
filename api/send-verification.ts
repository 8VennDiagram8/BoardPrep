import { resolveSender } from '../server/brevo.ts'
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
    brevoApiKey: process.env.BREVO_API_KEY,
    fromEmail: process.env.BREVO_FROM_EMAIL,
    fromName: process.env.BREVO_FROM_NAME ?? 'Studdi',
  }
  if (!env.supabaseUrl || !env.serviceRoleKey || !env.brevoApiKey) {
    return res.status(500).json({
      error: 'Email verification is not configured on the server. Contact the administrator.',
    })
  }

  let sender
  try {
    sender = resolveSender(env.fromEmail, env.fromName)
  } catch (cause) {
    return res.status(500).json({ error: cause instanceof Error ? cause.message : 'Invalid sender email.' })
  }

  const config = {
    supabaseUrl: env.supabaseUrl,
    serviceRoleKey: env.serviceRoleKey,
    brevoApiKey: env.brevoApiKey,
    sender,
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
  const allowedPrograms = ['ecele', 'ectle', 'cele', 'mele', 'reele']
  if (!allowedPrograms.includes(body.programId ?? '')) {
    return res.status(400).json({ error: 'Choose a valid program.' })
  }

  try {
    await sendSignupVerification(
      {
        email,
        password,
        name: name || email.split('@')[0],
        programId: body.programId!,
        redirectTo: body.redirectTo,
      },
      config,
    )
    return res.status(200).json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not send the verification email.'
    if (/unrecogni[sz]ed ip|authorised_ips|authorized_ips|not authori[sz]ed|ip address/i.test(message)) {
      return res.status(403).json({
        error: 'Brevo is blocking this server because its IP is not whitelisted. Turn off IP restrictions in Brevo (Security → Authorised IPs) or add the outbound IP.',
      })
    }
    if (/sender|from field|invalid `?from`?|domain|not verified|unauthorized|api key/i.test(message)) {
      return res.status(500).json({
        error: 'Email delivery failed. Check BREVO_API_KEY and BREVO_FROM_EMAIL (the sender must be registered in Brevo).',
      })
    }
    const status = /already registered|already exists|duplicate/i.test(message) ? 409 : 502
    return res.status(status).json({ error: message })
  }
}
