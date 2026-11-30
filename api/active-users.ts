import { getActiveUsers } from '../server/active-users.ts'

interface ResponseLike {
  status: (code: number) => ResponseLike
  json: (body: unknown) => void
}

export default async function handler(_req: unknown, res: ResponseLike) {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  // Demo mode / unconfigured server: just the current visitor.
  if (!url || !key) return res.status(200).json({ count: 1 })

  try {
    const count = await getActiveUsers(url, key)
    return res.status(200).json({ count })
  } catch {
    return res.status(200).json({ count: 1 })
  }
}
