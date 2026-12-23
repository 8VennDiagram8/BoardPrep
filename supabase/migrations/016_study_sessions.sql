-- Study timer sessions and weekly targets, private to each account.
-- Separate from practice/mock attempts.

create table if not exists public.study_sessions (
  id                text primary key,
  user_id           text not null,
  session_date      date not null,
  duration_seconds  integer not null default 0,
  note              text not null default '',
  created_at        timestamptz not null default now()
);

create index if not exists study_sessions_user_date_idx on public.study_sessions (user_id, session_date);

alter table public.study_sessions enable row level security;

create policy "study_sessions readable by owner" on public.study_sessions
  for select using (auth.uid()::text = user_id);
create policy "study_sessions insertable by owner" on public.study_sessions
  for insert with check (auth.uid()::text = user_id);
create policy "study_sessions deletable by owner" on public.study_sessions
  for delete using (auth.uid()::text = user_id);

create table if not exists public.study_targets (
  user_id    text primary key,
  targets    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.study_targets enable row level security;

create policy "study_targets readable by owner" on public.study_targets
  for select using (auth.uid()::text = user_id);
create policy "study_targets insertable by owner" on public.study_targets
  for insert with check (auth.uid()::text = user_id);
create policy "study_targets updatable by owner" on public.study_targets
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
