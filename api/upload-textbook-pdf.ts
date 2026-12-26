import {
  createSignedTextbookDownload,
  createSignedTextbookUpload,
  uploadTextbookPdf,
} from '../server/storageAdmin.ts'

interface RequestLike {
  method?: string
  body?: { fileName?: string; fileData?: string; filePath?: string; mode?: 'signed' | 'direct' | 'download' } | null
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

  try {
    if (body.mode === 'download') {
      if (!body.filePath) {
        return res.status(400).json({ error: 'A filePath is required.' })
      }
      const downloadUrl = await createSignedTextbookDownload(body.filePath)
      return res.status(200).json({ downloadUrl })
    }

    if (!body.fileName) {
      return res.status(400).json({ error: 'A file name is required.' })
    }

    const id = `tbx-${crypto.randomUUID()}`
    if (body.mode === 'signed' || !body.fileData) {
      const signed = await createSignedTextbookUpload(id)
      return res.status(200).json({ id, ...signed })
    }
    if (body.fileData.length > 4_000_000) {
      return res.status(413).json({ error: 'Textbook PDF is too large for direct upload. Use signed upload instead.' })
    }
    const { path } = await uploadTextbookPdf(id, body.fileData)
    return res.status(200).json({ id, path })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not store the textbook PDF.'
    return res.status(502).json({ error: message })
  }
}
