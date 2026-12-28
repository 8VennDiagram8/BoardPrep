import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import {
  digestTextbook,
  extractQuestionsFromPdf,
  generateFlashcards,
  generateQuestions,
  sanitizeReferences,
  sanitizeTopics,
  solveQuestion,
  type GenerateQuestionsInput,
} from './server/gemini.ts'
import { generateStudyNote } from './server/gemini.ts'
import {
  createSignedTextbookDownload,
  createSignedTextbookUpload,
  uploadTextbookPdf,
} from './server/storageAdmin.ts'
import { resolveSender } from './server/brevo.ts'
import { sendSignupVerification } from './server/signup.ts'
import { dispatchDuePushNotifications } from './server/push.ts'
import {
  handlePushConfig,
  handlePushDispatch,
  handlePushSubscribe,
  handlePushTest,
  handlePushUnsubscribe,
} from './server/pushApi.ts'
import type { ProgramId } from './src/lib/types.ts'

interface ImportBody extends Partial<GenerateQuestionsInput> {
  fileName?: string
  fileData?: string
}

async function readJson(req: any): Promise<Record<string, any>> {
  let raw = ''
  for await (const chunk of req) raw += chunk.toString()
  return raw ? JSON.parse(raw) : {}
}

function send(res: any, status: number, payload: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY
  if (!key) {
    throw new Error('The AI service is not configured. Add the API key to .env.local and restart the dev server.')
  }
  return key
}

function pushMiddleware(handler: (req: any, res: any) => unknown) {
  return async (req: any, res: any) => {
    // Vite middlewares get Node's req/res; the shared push handlers use a
    // Vercel-compatible status().json() response interface.
    const response = {
      status(code: number) {
        res.statusCode = code
        return response
      },
      json(body: unknown) {
        send(res, res.statusCode || 200, body)
      },
    }
    try {
      await handler(req, response)
    } catch (error) {
      send(res, 500, { error: error instanceof Error ? error.message : 'Push request failed.' })
    }
  }
}

/** Serves the same endpoints locally so `npm run dev` works without Vercel. */
function geminiApiPlugin() {
  return {
    name: 'boardprep-gemini-api',
    configureServer(server: any) {
      server.middlewares.use('/api/push-config', pushMiddleware(handlePushConfig))
      server.middlewares.use('/api/push-subscribe', pushMiddleware(handlePushSubscribe))
      server.middlewares.use('/api/push-unsubscribe', pushMiddleware(handlePushUnsubscribe))
      server.middlewares.use('/api/push-dispatch', pushMiddleware(handlePushDispatch))
      server.middlewares.use('/api/push-test', pushMiddleware(handlePushTest))

      // Local equivalent of the Vercel cron: checks due reminders every minute.
      const dispatchTimer = setInterval(() => {
        void dispatchDuePushNotifications().catch((error) => {
          console.error('[studdi:push] dev dispatch failed', error)
        })
      }, 60_000)
      dispatchTimer.unref?.()

      server.middlewares.use('/api/send-verification', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            email?: string
            password?: string
            name?: string
            programId?: string
            redirectTo?: string
          }
          const supabaseUrl = process.env.SUPABASE_URL
          const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
          const brevoApiKey = process.env.BREVO_API_KEY
          if (!supabaseUrl || !serviceRoleKey || !brevoApiKey) {
            return send(res, 500, { error: 'Email verification is not configured on the server.' })
          }
          if (!body.email || !body.password || !body.redirectTo || !body.programId) {
            return send(res, 400, { error: 'Email, password, program and redirect URL are required.' })
          }
          await sendSignupVerification(
            {
              email: body.email,
              password: body.password,
              name: body.name ?? '',
              programId: body.programId,
              redirectTo: body.redirectTo,
            },
            {
              supabaseUrl,
              serviceRoleKey,
              brevoApiKey,
              sender: resolveSender(
                process.env.BREVO_FROM_EMAIL,
                process.env.BREVO_FROM_NAME ?? 'Studdi',
              ),
            },
          )
          send(res, 200, { ok: true })
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Could not send the email'
          if (/unrecogni[sz]ed ip|authorised_ips|authorized_ips|not authori[sz]ed|ip address/i.test(message)) {
            return send(res, 403, {
              error: 'Brevo is blocking this IP. Turn off IP restrictions in Brevo (Security → Authorised IPs) or add your IP.',
            })
          }
          send(res, 400, { error: message })
        }
      })

      server.middlewares.use('/api/generate-notes', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            programName?: string
            subjectName?: string
            topicName?: string
            light?: boolean
            questions?: Array<{ prompt?: string; explanation?: string; source?: 'question-bank' | 'flashcard' }>
            existingNotes?: Array<{ title?: string; label?: string; summary?: string }>
            references?: unknown
          }
          if ((!body.questions?.length && !sanitizeReferences(body.references).length) || !body.subjectName) {
            return send(res, 400, { error: 'Questions and subject are required.' })
          }
          const note = await generateStudyNote(
            {
              programName: body.programName ?? 'Exam',
              subjectName: body.subjectName,
              topicName: body.topicName ?? 'Topic',
              questions: (body.questions ?? []).map((item) => ({
                prompt: item.prompt ?? '',
                explanation: item.explanation ?? '',
                source: item.source,
              })),
              existingNotes: (body.existingNotes ?? []).map((item) => ({
                title: item.title ?? '',
                label: item.label,
                summary: item.summary ?? '',
              })),
              light: body.light,
              references: sanitizeReferences(body.references, body.light ? 3000 : 6000),
            },
            getApiKey(),
          )
          send(res, 200, note)
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'Could not generate notes' })
        }
      })

      server.middlewares.use('/api/generate-questions', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as Partial<GenerateQuestionsInput>
          const questions = await generateQuestions(
            {
              programId: body.programId!,
              subjectId: body.subjectId!,
              topicId: body.topicId!,
              programName: body.programName ?? body.programId?.toUpperCase() ?? 'Exam',
              subjectName: body.subjectName ?? body.subjectId ?? 'Subject',
              topicName: body.topicName ?? 'Topic',
              count: body.count ?? 5,
              difficulty: body.difficulty ?? 'mixed',
              references: sanitizeReferences(body.references),
            },
            getApiKey(),
          )
          send(res, 200, { questions })
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'Generation failed' })
        }
      })

      server.middlewares.use('/api/import-pdf', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as ImportBody
          if (!body.fileData) return send(res, 400, { error: 'A PDF file is required.' })
          if (body.fileData.length > 4_000_000) {
            return send(res, 413, { error: 'PDF is too large. Please use a file under 3 MB.' })
          }
          const questions = await extractQuestionsFromPdf(
            {
              programId: body.programId!,
              subjectId: body.subjectId!,
              topicId: body.topicId!,
              programName: body.programName ?? body.programId?.toUpperCase() ?? 'Exam',
              subjectName: body.subjectName ?? body.subjectId ?? 'Subject',
              topicName: body.topicName ?? 'Topic',
              count: 0,
              difficulty: 'mixed',
              autoDetectTopic: body.autoDetectTopic ?? false,
              topics: sanitizeTopics(body.topics),
            },
            getApiKey(),
            body.fileData,
            body.fileName ?? 'document.pdf',
          )
          send(res, 200, { questions })
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'PDF import failed' })
        }
      })

      server.middlewares.use('/api/generate-flashcards', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            targets?: Array<{
              id?: string
              programId?: ProgramId
              subjectId?: string
              name?: string
              programName?: string
              subjectName?: string
            }>
            perTopic?: number
            references?: unknown
          }
          if (!body.targets?.length) return send(res, 400, { error: 'At least one topic is required.' })
          const cards = await generateFlashcards(
            {
              targets: body.targets.map((target) => ({
                id: target.id!,
                programId: target.programId!,
                subjectId: target.subjectId!,
                name: target.name ?? 'Topic',
                programName: target.programName ?? 'Exam',
                subjectName: target.subjectName ?? 'Subject',
              })),
              perTopic: body.perTopic ?? 5,
              references: sanitizeReferences(body.references),
            },
            getApiKey(),
          )
          send(res, 200, { flashcards: cards })
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'Flashcard generation failed' })
        }
      })

      server.middlewares.use('/api/upload-textbook-pdf', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            fileName?: string
            fileData?: string
            filePath?: string
            mode?: 'signed' | 'direct' | 'download'
          }
          if (body.mode === 'download') {
            if (!body.filePath) return send(res, 400, { error: 'A filePath is required.' })
            const downloadUrl = await createSignedTextbookDownload(body.filePath)
            return send(res, 200, { downloadUrl })
          }
          if (!body.fileName) return send(res, 400, { error: 'A file name is required.' })
          const id = `tbx-${crypto.randomUUID()}`
          if (body.mode === 'signed' || !body.fileData) {
            const signed = await createSignedTextbookUpload(id)
            return send(res, 200, { id, ...signed })
          }
          if (body.fileData.length > 4_000_000) {
            return send(res, 413, { error: 'Textbook PDF is too large for direct upload.' })
          }
          const { path } = await uploadTextbookPdf(id, body.fileData)
          send(res, 200, { id, path })
        } catch (error) {
          send(res, 502, { error: error instanceof Error ? error.message : 'Could not store the textbook PDF.' })
        }
      })

      server.middlewares.use('/api/digest-textbook', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            fileName?: string
            fileData?: string
            filePath?: string
            pageRange?: string
          }
          if (!body.fileData && !body.filePath) {
            return send(res, 400, { error: 'A PDF is required (either fileData or filePath).' })
          }
          if (body.fileData && body.fileData.length > 4_000_000) {
            return send(res, 413, { error: 'PDF batch is too large. Send smaller page batches.' })
          }
          const referenceText = await digestTextbook(
            {
              fileName: body.fileName ?? 'textbook.pdf',
              fileData: body.fileData,
              filePath: body.filePath,
              pageRange: body.pageRange,
            },
            getApiKey(),
          )
          send(res, 200, { referenceText })
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'Could not read this textbook PDF' })
        }
      })

      server.middlewares.use('/api/solve-question', async (req: any, res: any) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
        try {
          const body = await readJson(req) as {
            prompt?: string
            options?: string[]
            programId?: ProgramId
            programName?: string
            subjectName?: string
            topicName?: string
          }
          if (!body.prompt?.trim() || !Array.isArray(body.options) || body.options.length < 2) {
            return send(res, 400, { error: 'A question and at least two options are required.' })
          }
          const solved = await solveQuestion(
            {
              prompt: body.prompt,
              options: body.options,
              programId: body.programId ?? 'ecele',
              programName: body.programName ?? 'Exam',
              subjectName: body.subjectName ?? 'Subject',
              topicName: body.topicName ?? 'Topic',
            },
            getApiKey(),
          )
          send(res, 200, solved)
        } catch (error) {
          send(res, 400, { error: error instanceof Error ? error.message : 'Could not solve the question' })
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of [
    'GEMINI_API_KEY',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'BREVO_API_KEY',
    'BREVO_FROM_EMAIL',
    'BREVO_FROM_NAME',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'VAPID_SUBJECT',
    'CRON_SECRET',
  ]) {
    if (!process.env[key] && env[key]) process.env[key] = env[key]
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      geminiApiPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png', 'images/studdi favicon.jpg', 'push-sw.js'],
        manifest: {
          name: 'Studdi — Exam Reviewer',
          short_name: 'Studdi',
          description: 'Interactive exam reviewer with practice questions, mock exams, notes and flashcards.',
          lang: 'en',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait-primary',
          background_color: '#ffffff',
          theme_color: '#ffffff',
          // No maskable icon: Chrome renders maskable icons as adaptive icons on the
          // Android splash, which adds a white frame around the logo.
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          importScripts: ['/push-sw.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf,json}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],
  }
})
