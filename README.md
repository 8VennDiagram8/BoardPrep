# Studdi

An interactive exam reviewer built with **Vite + React + TypeScript + Tailwind CSS**, with optional **Supabase** auth/data sync and **Vercel** deployment.

Currently bundled programs:

- **ECELE** — Electronics Engineering Licensure Examination
- **ECTLE** — Electronics Technician Licensure Examination
- **CELE** — Civil Engineering Licensure Examination
- **MELE** — Mechanical Engineering Licensure Examination
- **REELE** — Registered Electrical Engineer Licensure Examination

The catalog is data-driven, so more programs, subjects and topics can be added later.

## Features

- Program and subject browser with per-topic progress
- Topic practice drills with instant feedback and explanations; select one, multiple, or all topics per session, with a 10–100 question dropdown in steps of 10
- Timed mixed-subject mock exams with a countdown and locked answers, up to 100 items
- Results page with score, subject breakdown and full answer review
- Flashcards with flip, shuffle, known/review-again tracking, plus AI-generated and manually typed **concept-only** cards
- **Question bank tools** — generate questions with AI, extract them from uploaded PDFs, or type them manually — all with answers and solutions
- **Questionnaires** — admin-only full question bank with answers and solutions; filter by program/subject/topic and search
- **Notes** (sidebar page) — folder navigation: subject folders → topic folders → notes. Fetch concepts from the bank into a note that must be verified before saving. Two-column note cards (text above formulas on the left, images on the right), drag to reorder, colour-coded subtopic labels with filtering. Equation blocks use a full MathLive editor with a Word-style toolbar, virtual keyboard, KaTeX preview, LaTeX source and math.js evaluation
- Progress analytics: accuracy trend, mastery table, streak and session history
- Header shows the number of users **online now** via Supabase Realtime presence and a rotating daily motivational quote
- Guest (demo) mode is **viewing only** — guests can browse programs and topics but cannot take practice drills or mock exams, use flashcards, or access the question bank
- Supabase email/password authentication
- **Organize** — separate to-do and events/activities forms plus a month calendar showing tasks, events, practice/mock sessions and study timer sessions; upcoming tasks/events appear in the dashboard
- **Study timer** — header "Start study" dropdown with weekly hour targets and a pause/resume/finish stopwatch; finished sessions are logged separately from practice exams and shown on the calendar
- **Feedback** — send feedback, bug reports, reviews (with rating) and suggestions; `venjrd@gmail.com` gets an inbox to triage and resolve them
- **Exam countdown** — add your exam date/time in Settings and see a live countdown on the dashboard and in the header
- Light/dark themes, responsive layout, JSON progress export

## Progressive Web App

Studdi is installable as a PWA. A production build generates `manifest.webmanifest`, a service worker and offline precaching for the app shell, fonts and icons. On Android, open the site in Chrome and use **Install app**; on iOS, use Safari's **Share → Add to Home Screen**. Once installed it runs in standalone mode with its own icon.

App data and AI/email features still require a network connection — only the interface is cached offline.

Run `npm run icons:generate` to rebuild the PWA icons from `public/images/studdi favicon.png`.

### Push notifications while the app is closed

Studdi supports real **Web Push** so the reminders enabled in **Settings → Notifications** (task reminders with their lead time, event & activity reminders with their lead time, and the daily study reminder at its configured time) arrive on a phone even when the PWA is closed or not in the background:

1. Run migration `022_push_subscriptions.sql` (`push_subscriptions` + `push_notification_log`).
2. Generate VAPID keys with `npx web-push generate-vapid-keys` and add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `CRON_SECRET` to `.env.local` and Vercel (server-only).
3. Keep `/api/push` (or `/api/push?action=dispatch`) being called every minute so closed-app reminders fire on time. **On the Vercel Free (Hobby) plan**, `vercel.json` only sets a daily fallback cron (`0 3 * * *`) because Hobby limits cron jobs to once per day — choose one of these free per-minute schedulers instead of upgrading:
   - **Supabase Cron (recommended, no extra service):** enable the `pg_cron` and `pg_net` extensions in Supabase → Database → Extensions, then run in the SQL Editor (replace the URL and secret):
     ```sql
     select cron.schedule(
       'studdi-push-dispatch',
       '* * * * *',
       $$
       select net.http_post(
         url := 'https://your-app.vercel.app/api/push?action=dispatch',
         headers := '{"Content-Type": "application/json", "Authorization": "Bearer YOUR_CRON_SECRET"}'::jsonb
       )
       $$
     );
     ```
   - **cron-job.org (free, no Supabase extensions needed):** create a job with URL `https://your-app.vercel.app/api/push?action=dispatch`, method `POST`, schedule **Every minute**, and header `Authorization: Bearer YOUR_CRON_SECRET`.
   - On Vercel Pro, you can instead change `vercel.json`'s cron back to `* * * * *`.
4. In **Settings → Notifications**, tap **Enable notifications** / **Enable background push** (and **Send test** to verify). On iOS, install Studdi to the Home Screen first (iOS 16.4+).

Each subscriber's reminders are computed in their own time zone and deduplicated in `push_notification_log`; the dev server runs its own dispatch timer, and opening the PWA also flushes reminders that came due while it was closed. A 5-minute grace window keeps delivery reliable even with scheduler jitter.

Notification logic: when the app is open, a red dot with an unread count appears on the bell icon for new notification log entries; opening/reading them clears the dot. When the app is closed or in the background, a Web Push notification is triggered for new log entries and re-sent (up to a few times) while an entry is still unread. Notification triggers follow the enabled Settings toggles (tasks, events/activities, daily study reminder) and daily study reminders call out the topics with the lowest mastery (areas needing attention) with a direct link to practice.

All foreground and push notifications appear in the bell dropdown in the app header, including ones delivered while the app was closed (after migrations `023_notification_logs.sql` and `024_notification_inbox.sql`).

Idle nudges remain foreground-only. Foreground reminders shown by the in-app watcher are suppressed by the service worker while the app is visible, so notifications are not duplicated.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:5173. With no environment variables the app runs in **demo mode**: content is bundled in `src/data/seed.ts` and attempts are stored in `localStorage`.

## Connect Supabase

1. Create a Supabase project.
2. Run [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql) in the SQL editor.
3. Run migrations `002_generated_questions.sql`, `003_manual_question_source.sql`, `004_question_ownership.sql`, `005_exam_dates.sql`, `006_flashcard_ownership.sql`, `007_program_accents.sql`, `008_profile_program.sql`, `009_study_tasks.sql`, `010_feedback.sql`, `013_study_notes.sql`, `014_note_labels_order.sql`, `015_calendar_events.sql`, `016_study_sessions.sql`, `017_source_textbooks.sql`, `018_source_textbooks_topic_and_storage.sql`, `019_realtime_sync.sql`, `019_task_repeat_and_end_date.sql`, `020_profile_settings.sql`, `021_task_series_id.sql`, `022_push_subscriptions.sql`, `023_notification_logs.sql` and `024_notification_inbox.sql` in order.
4. Run [`supabase/seed.sql`](supabase/seed.sql) to load the starter question bank.
5. Copy `.env.example` to `.env.local` and fill in your project URL and anon key.
6. Restart the dev server.

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

The app falls back to the bundled catalog if Supabase is unreachable, so it still works offline.

### Real-time web ↔ mobile sync

Migration `019_realtime_sync.sql` enables Supabase Realtime for all synced tables. When the web app and the mobile PWA are signed into the same account, any change on one device (questions, flashcards, notes, attempts, tasks, events, study sessions, feedback, source textbooks, profile) appears on the other immediately via Postgres Changes. Local-only preferences (theme/settings, selected source textbooks, known flashcard marks) sync via Realtime Broadcast, and same-browser tabs stay in sync through `storage` events.

> Change the content in `src/data/seed.ts`, then run `npm run seed:generate` to regenerate `supabase/seed.sql`.

### Program access

New accounts choose **one program at signup**. After signing in, only that program is available — the others appear locked throughout the dashboard, program browser, practice, question bank, flashcards and exam dates. Guests in demo mode can explore all programs.

`venjrd@gmail.com` is the admin account and always has access to all programs. Run migration `008_profile_program.sql` to store the chosen program on `profiles` and flag the admin.

> This is UI-level program scoping, not a security boundary — the bundled catalog is intentionally public read-only.

### Per-account data

Every signed-in account has its own data. localStorage keys are suffixed with the account id (`studdi:settings:<id>`, `studdi:attempts:<id>`, `studdi:known:<id>`, `studdi:custom-questions:<id>`, `studdi:custom-flashcards:<id>`, `studdi:exam-dates:<id>`, `studdi:todos:<id>`), and guests get their own generated guest id. In Supabase, `attempts` and user-added `questions` have a `user_id` and RLS policies that expose only the owner's rows. The bundled seed catalog is shared and read-only. Switching accounts on the same browser therefore never mixes progress, preferences, flashcard marks or generated questions.

## Email verification with Brevo

Signup verification emails are sent through [Brevo](https://www.brevo.com) from Studdi's own serverless route:

1. Create a Brevo API key and **register the sender address** in Brevo (Settings → Senders & Domains → Add a sender). No custom domain is needed — `studdi.official@gmail.com` works if it's registered in your Brevo account. `BREVO_FROM_EMAIL` accepts `name@example.com` or `Studdi <name@example.com>`; `BREVO_FROM_NAME` sets the display name (default: `Studdi`).
   - If Brevo reports an *unrecognised IP address*, disable IP restrictions in **Brevo → Security → Authorised IPs**. Vercel serverless functions use changing outbound IPs, so a fixed whitelist usually won't work.
2. Supabase → **Authentication → URL Configuration** has exactly two fields — set both:
   - **Site URL**: your app origin (`http://localhost:5173` locally, `https://<your-vercel-domain>` in production)
   - **Redirect URLs**: add `http://localhost:5173/auth/callback` and `https://<your-vercel-domain>/auth/callback`
3. Leave **Authentication → Providers → Email → Confirm email** as-is (on is fine). Our server uses the Supabase **admin** `generateLink` endpoint, which creates the user and a one-time link but does **not** send Supabase's own email — so there is no duplicate. The Brevo email link calls `verifyOtp`, which confirms the email.
4. Add these **server-only** variables to `.env.local` and Vercel:

```env
BREVO_API_KEY=your_brevo_api_key
BREVO_FROM_EMAIL=studdi.official@gmail.com
BREVO_FROM_NAME=Studdi
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

`SUPABASE_SERVICE_ROLE_KEY` is used only on the server to create a one-time signup link. The user clicks the link in the Brevo email, lands on `/auth/callback`, and the app completes verification with Supabase before opening the dashboard.

> If you previously used Resend, delete `RESEND_API_KEY` / `RESEND_FROM_EMAIL` and add the Brevo variables above, then redeploy.

> Never expose the service role key in a `VITE_` variable or browser code.

## Question bank tools

Open **Question Bank** in the sidebar. It has three tabs:

- **Generate** — pick an exam program, subject and scope (single topic, all topics in a subject, or all topics in the program), choose 10–100 questions per topic from a dropdown, then generate. Every item has four options, one correct answer and a written solution.
- **Import PDF** — upload a PDF (up to 20 MB). Large files are split into page batches in the browser and processed one batch at a time, so dense questionnaires (hundreds or thousands of items) aren't cut off by a single response limit. Choose **Pages per batch** (2–10; smaller = more thorough). With **auto-detect topic per question** on (default), each question is classified into the most relevant topic — even when the questionnaire is randomly ordered — and the preview groups questions by detected topic. You can turn it off to tag everything under one chosen topic.
- **Type manually** — enter a question and four options. If the answer isn't given, click **Generate answer & solution** to have the correct option, explanation and difficulty filled in automatically. Build a draft and save it when done; you can edit draft items before saving.

### Flashcards

The **Flashcards** page has three tabs: **Study deck** (flip/shuffle/known tracking), **Generate** and **Type manually**. Generated and typed cards are **purely conceptual** — definitions, principles, textbook concepts and exam rules, never calculations. Generation runs in the background like the question tools and auto-saves each topic's cards.

Saved questions immediately appear in practice, mock exams, analytics and flashcard topics.

The browser calls Studdi's own `/api/generate-questions`, `/api/import-pdf`, `/api/solve-question` and `/api/generate-flashcards` routes. The key is **server-side only** — set the API key environment variable in `.env.local` for development or in Vercel for production; there is no key field in the UI and the key is never sent to the browser. Structured JSON output is used for reliable results.

```env
GEMINI_API_KEY=your-gemini-api-key
```

PDF extraction saves each finished batch to the question bank immediately, so you can **Cancel** at any time and keep everything extracted so far. Progress shows the current page range and the running saved count.

Generation and PDF extraction run in a module-level job store (`src/lib/jobs.ts`), so they continue in the background when you switch Question Bank tabs or navigate to another page. Return to the tab any time to see live progress, preview results, or cancel.

Questions are stored in `localStorage` in demo mode, or in the Supabase `questions` table when connected (run migrations `002` and `003`).

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Preview the production build |
| `npm run lint` | Run oxlint |
| `npm run seed:generate` | Regenerate Supabase seed SQL from the TS catalog |

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. Import the repository in Vercel (framework preset: Vite).
3. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `CRON_SECRET` as environment variables (all optional; the extra server-side ones enable background push).
4. Deploy. `vercel.json` handles SPA rewrites and the `/api` function.

GitHub Actions CI runs on pushes and pull requests (see `.github/workflows/ci.yml`).

## Project structure

```
src/
  components/     App shell and shared UI
  context/        Auth and application state
  data/           Bundled catalog (programs, questions, flashcards)
  lib/            Supabase client, API layer, local storage, helpers
  pages/          Route screens
api/              Vercel serverless function for question generation
server/           Shared AI generation logic (used by Vercel + dev server)
supabase/
  migrations/     Database schema and RLS policies
  seed.sql        Generated starter content
scripts/          Seed generator
```

## Adding a program

Add an entry to `programs` and its subjects/topics/questions in `src/data/seed.ts`, then regenerate the SQL seed. The UI automatically discovers new programs from the catalog.

---

Study with purpose. Review responsibly.
