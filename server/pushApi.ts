import { createPushAdminClient, getPushServerEnv, isPushConfigured, verifyUserAccessToken } from './pushAdmin.ts'
import {
  clearInbox,
  dispatchDuePushNotifications,
  getPushLogs,
  markInboxRead,
  saveInboxLog,
  sendTestPush,
} from './push.ts'

export interface ApiRequestLike {
  method?: string
  url?: string
  headers?: Record<string, string | string[] | undefined> | { get?: (name: string) => string | null }
  body?: unknown
  query?: Record<string, string | string[] | undefined>
}

export interface ApiResponseLike {
  status: (code: number) => ApiResponseLike
  json: (body: unknown) => void
}

function readHeader(req: ApiRequestLike, name: string): string | undefined {
  const headers = req.headers as Record<string, string | string[] | undefined> | undefined
  const direct = headers?.[name] ?? headers?.[name.toLowerCase()]
  if (typeof direct === 'string') return direct
  if (Array.isArray(direct)) return direct[0]
  const getter = (req.headers as { get?: (key: string) => string | null } | undefined)?.get
  return getter ? (getter.call(req.headers, name) ?? undefined) : undefined
}

function bearerToken(req: ApiRequestLike): string | undefined {
  const auth = readHeader(req, 'authorization')
  return auth?.replace(/^Bearer\s+/i, '').trim() || undefined
}

async function readBody(req: ApiRequestLike): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') return req.body as Record<string, unknown>
  if (typeof req.body === 'string') return JSON.parse(req.body) as Record<string, unknown>
  const asRequest = req as unknown as { json?: () => Promise<unknown>; on?: unknown }
  if (typeof asRequest.json === 'function') return (await asRequest.json()) as Record<string, unknown>
  if (!asRequest.on) return {}
  let text = ''
  for await (const chunk of req as unknown as AsyncIterable<Buffer | string>) text += chunk.toString()
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

function safeTimeZone(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'UTC'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return value
  } catch {
    return 'UTC'
  }
}

/** Reads the `action` selector from the query string on /api/push?action=... */
function readAction(req: ApiRequestLike): string {
  const fromQuery = req.query?.action
  if (typeof fromQuery === 'string') return fromQuery
  if (Array.isArray(fromQuery)) return fromQuery[0] ?? ''
  if (req.url) {
    try {
      return new URL(req.url, 'http://localhost').searchParams.get('action') ?? 'dispatch'
    } catch {
      return 'dispatch'
    }
  }
  return 'dispatch'
}

/** Single entry point for all push endpoints: /api/push?action=... (defaults to dispatch) */
export async function handlePushRequest(req: ApiRequestLike, res: ApiResponseLike) {
  const action = readAction(req)
  switch (action) {
    case 'config':
      return handlePushConfig(req, res)
    case 'subscribe':
      return handlePushSubscribe(req, res)
    case 'unsubscribe':
      return handlePushUnsubscribe(req, res)
    case 'dispatch':
      return handlePushDispatch(req, res)
    case 'test':
      return handlePushTest(req, res)
    case 'logs':
      return handlePushLogs(req, res)
    case 'log':
      return handleInboxLog(req, res)
    case 'read':
      return handleInboxRead(req, res)
    case 'clear':
      return handleInboxClear(req, res)
    default:
      return res.status(400).json({ error: 'Unknown push action.' })
  }
}

/** Public VAPID key used by the browser to create a push subscription. */
export function handlePushConfig(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  return res.status(200).json({
    publicKey: getPushServerEnv().vapidPublicKey || null,
    configured: isPushConfigured(),
  })
}

/** Registers (or refreshes) this device's push subscription for the signed-in user. */
export async function handlePushSubscribe(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to enable background notifications.' })
  const admin = createPushAdminClient()
  if (!admin) return res.status(500).json({ error: 'Push storage is not configured.' })

  let body: Record<string, unknown>
  try {
    body = await readBody(req)
  } catch {
    return res.status(400).json({ error: 'Invalid subscription payload.' })
  }
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
  const keys = (body.keys && typeof body.keys === 'object' ? body.keys : {}) as Record<string, unknown>
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh : ''
  const auth = typeof keys.auth === 'string' ? keys.auth : ''
  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    return res.status(400).json({ error: 'A valid push subscription is required.' })
  }

  const { error } = await admin.from('push_subscriptions').upsert(
    {
      endpoint,
      user_id: userId,
      p256dh,
      auth,
      timezone: safeTimeZone(body.timezone),
      user_agent: (typeof body.userAgent === 'string' ? body.userAgent : '').slice(0, 300),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  )
  if (error) return res.status(500).json({ error: 'Could not save the push subscription.' })
  return res.status(200).json({ ok: true })
}

/** Removes this device's push subscription. */
export async function handlePushUnsubscribe(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to manage notifications.' })
  const admin = createPushAdminClient()
  if (!admin) return res.status(500).json({ error: 'Push storage is not configured.' })

  const body = await readBody(req)
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
  if (endpoint) {
    await admin.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', userId)
  } else {
    await admin.from('push_subscriptions').delete().eq('user_id', userId)
  }
  return res.status(200).json({ ok: true })
}

/**
 * Dispatch due reminders. Called every minute by Vercel Cron (CRON_SECRET), or
 * by a signed-in user's PWA when opened (for that user only).
 */
export async function handlePushDispatch(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  const token = bearerToken(req)
  const cronSecret = getPushServerEnv().cronSecret
  const isVercelCron =
    Boolean(readHeader(req, 'x-vercel-cron')) ||
    /vercel-cron/i.test(readHeader(req, 'user-agent') ?? '')
  let userOnly: string[] | undefined

  if (cronSecret ? token === cronSecret : isVercelCron) {
    // Authorized cron invocation for every subscriber.
  } else {
    const userId = await verifyUserAccessToken(token)
    if (!userId) return res.status(401).json({ error: 'Unauthorized' })
    userOnly = [userId]
  }

  try {
    const result = await dispatchDuePushNotifications(new Date(), userOnly)
    return res.status(200).json({ ok: true, ...result })
  } catch (error) {
    console.error('[studdi:push] dispatch failed', error)
    return res.status(500).json({ error: 'Could not dispatch reminders.' })
  }
}

/** Returns delivered push notifications for the account's notification history. */
export async function handlePushLogs(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to view notifications.' })
  try {
    const entries = await getPushLogs(userId)
    return res.status(200).json({ entries })
  } catch (error) {
    console.error('[studdi:push] logs failed', error)
    return res.status(200).json({ entries: [] })
  }
}

/** Stores a foreground notification in the server inbox. */
export async function handleInboxLog(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to save notifications.' })
  const body = await readBody(req)
  const id = typeof body.id === 'string' ? body.id : ''
  const title = typeof body.title === 'string' ? body.title : ''
  const tag = typeof body.tag === 'string' ? body.tag : ''
  if (!id || !title || !tag) return res.status(400).json({ error: 'Incomplete notification entry.' })
  await saveInboxLog(userId, {
    id,
    title,
    body: typeof body.body === 'string' ? body.body : '',
    tag,
    url: typeof body.url === 'string' ? body.url : undefined,
    kind: typeof body.kind === 'string' ? body.kind : 'reminder',
  })
  return res.status(200).json({ ok: true })
}

/** Marks one, several, or all of the user's inbox entries as read. */
export async function handleInboxRead(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to manage notifications.' })
  const body = await readBody(req)
  const ids = Array.isArray(body.ids) ? body.ids.filter((item): item is string => typeof item === 'string') : undefined
  await markInboxRead(userId, ids)
  return res.status(200).json({ ok: true })
}

/** Clears the user's notification inbox. */
export async function handleInboxClear(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to manage notifications.' })
  await clearInbox(userId)
  return res.status(200).json({ ok: true })
}

/** Sends an immediate test notification to the requesting user's devices. */
export async function handlePushTest(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const userId = await verifyUserAccessToken(bearerToken(req))
  if (!userId) return res.status(401).json({ error: 'Sign in to test notifications.' })
  try {
    const result = await sendTestPush(userId)
    return res.status(200).json({ ok: result.sent > 0, ...result })
  } catch (error) {
    console.error('[studdi:push] test failed', error)
    return res.status(500).json({ error: 'Could not send the test notification.' })
  }
}
