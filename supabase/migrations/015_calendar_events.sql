-- Events and activities, separate from to-do tasks, private to each account.

create table if not exists public.events (
  id          text primary key,
  user_id     text not null,
  title       text not null,
  event_date  date not null,
  event_time  text not null default '',
  description text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists events_user_date_idx on public.events (user_id, event_date);

alter table public.events enable row level security;

create policy "events readable by owner" on public.events
  for select using (auth.uid()::text = user_id);
create policy "events insertable by owner" on public.events
  for insert with check (auth.uid()::text = user_id);
create policy "events deletable by owner" on public.events
  for delete using (auth.uid()::text = user_id);
