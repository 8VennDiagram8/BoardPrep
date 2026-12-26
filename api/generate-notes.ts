import { generateStudyNote, type NoteGenerationInput } from '../server/gemini.ts'

interface RequestLike {
  method?: string
  body?: NoteGenerationInput | null
}

interface ResponseLike {
  status: (code: number) => ResponseLike
  json: (body: unknown) => void
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'The AI service is not configured on the server.' })
  }

  const body = req.body
  const hasReferences = Array.isArray(body?.references) && body.references.length > 0
  if ((!body?.questions?.length && !hasReferences) || !body.subjectName) {
    return res.status(400).json({ error: 'Questions, source textbooks, and subject are required.' })
  }

  try {
    const note = await generateStudyNote(body, apiKey)
    return res.status(200).json(note)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not generate notes.'
    const status = /api key|401|403|invalid key/i.test(message) ? 401 : 502
    return res.status(status).json({ error: message })
  }
}
