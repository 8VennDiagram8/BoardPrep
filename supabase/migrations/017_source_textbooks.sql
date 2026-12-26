-- User-owned source textbooks used as references for AI generation and note summaries.

create table if not exists public.source_textbooks (
  id             text primary key,
  user_id        text not null,
  title          text not null,
  author         text not null default '',
  edition        text not null default '',
  program_id     text,
  subject_id     text,
  reference_text text not null default '',
  file_name      text,
  pdf_path       text,
  created_at     timestamptz not null default now()
);

create index if not exists source_textbooks_user_idx on public.source_textbooks (user_id, created_at desc);

alter table public.source_textbooks enable row level security;

create policy "source_textbooks readable by owner" on public.source_textbooks
  for select using (auth.uid()::text = user_id);
create policy "source_textbooks insertable by owner" on public.source_textbooks
  for insert with check (auth.uid()::text = user_id);
create policy "source_textbooks updatable by owner" on public.source_textbooks
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
create policy "source_textbooks deletable by owner" on public.source_textbooks
  for delete using (auth.uid()::text = user_id);
