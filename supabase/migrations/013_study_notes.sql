-- Study notes with typed content blocks, private to each account.

create table if not exists public.notes (
  id         text primary key,
  user_id    text not null,
  program_id text not null references public.programs(id) on delete cascade,
  subject_id text not null,
  topic_id   text not null,
  title      text not null,
  blocks     jsonb not null default '[]'::jsonb,
  verified   boolean not null default false,
  source     text not null default 'manual' check (source in ('generated', 'manual')),
  created_at timestamptz not null default now()
);

create index if not exists notes_user_topic_idx on public.notes (user_id, program_id, subject_id, topic_id);

alter table public.notes enable row level security;

create policy "notes readable by owner" on public.notes
  for select using (auth.uid()::text = user_id);
create policy "notes insertable by owner" on public.notes
  for insert with check (auth.uid()::text = user_id);
create policy "notes updatable by owner" on public.notes
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
create policy "notes deletable by owner" on public.notes
  for delete using (auth.uid()::text = user_id);
