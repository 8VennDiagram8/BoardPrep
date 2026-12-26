import { uploadTextbookPdf } from '../server/storageAdmin.ts'

interface RequestLike {
  method?: string
  body?: { fileName?: string; fileData?: string } | null
}

interface ResponseLike {
  status: (code: number) => ResponseLike
  json: (body: unknown) => void
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const body = req.body ?? {}
  if (!body.fileName || !body.fileData) {
    return res.status(400).json({ error: 'A file name and PDF data are required.' })
  }
  if (body.fileData.length > 4_000_000) {
    return res.status(413).json({ error: 'Textbook PDF is too large. Please use a file under 3 MB.' })
  }

  try {
    const id = `tbx-${crypto.randomUUID()}`
    const path = await uploadTextbookPdf(id, body.fileData)
    return res.status(200).json({ id, path })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not store the textbook PDF.'
    return res.status(502).json({ error: message })
  }
}
