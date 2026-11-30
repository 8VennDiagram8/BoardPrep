-- To-do items scheduled on a calendar date, private to each account.

create table if not exists public.todos (
  id         text primary key,
  user_id    text not null,
  title      text not null,
  notes      text not null default '',
  task_date  date not null,
  task_time  text not null default '',
  program_id text references public.programs(id) on delete set null,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists todos_user_date_idx on public.todos (user_id, task_date);

alter table public.todos enable row level security;

create policy "todos readable by owner" on public.todos
  for select using (auth.uid()::text = user_id);
create policy "todos insertable by owner" on public.todos
  for insert with check (auth.uid()::text = user_id);
create policy "todos updatable by owner" on public.todos
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
create policy "todos deletable by owner" on public.todos
  for delete using (auth.uid()::text = user_id);
