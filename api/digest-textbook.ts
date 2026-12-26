import { digestTextbook } from '../server/gemini.ts'

interface RequestLike {
  method?: string
  body?: { fileName?: string; fileData?: string; filePath?: string; pageRange?: string } | null
}

interface ResponseLike {
  status: (code: number) => ResponseLike
  json: (body: unknown) => void
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return res.status(500).json({
      error: 'The AI service is not configured on the server. Add the API key to your environment variables.',
    })
  }

  const body = req.body ?? {}
  if (!body.fileData && !body.filePath) {
    return res.status(400).json({ error: 'A PDF is required (either fileData or filePath).' })
  }
  if (body.fileData && body.fileData.length > 4_000_000) {
    return res.status(413).json({ error: 'PDF batch is too large. Send smaller page batches.' })
  }

  try {
    const referenceText = await digestTextbook(
      {
        fileName: body.fileName,
        fileData: body.fileData,
        filePath: body.filePath,
        pageRange: body.pageRange,
      },
      apiKey,
    )
    return res.status(200).json({ referenceText })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not read this textbook PDF.'
    const status = /api key|401|403|invalid key/i.test(message) ? 401 : 502
    return res.status(status).json({ error: message })
  }
}
