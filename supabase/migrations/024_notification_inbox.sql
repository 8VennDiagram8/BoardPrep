-- Unified notification inbox: foreground reminders create unread rows (bell badge),
-- and the background push dispatcher notifies subscribers for new or still-unread rows.

create table if not exists public.notification_inbox (
  id          text primary key,
  user_id     text not null,
  title       text not null,
  body        text not null,
  tag         text not null,
  url         text,
  kind        text not null default 'reminder',
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  pushed_at   timestamptz,
  push_count  integer not null default 0
);

create index if not exists notification_inbox_user_created_idx
  on public.notification_inbox (user_id, created_at desc);
create index if not exists notification_inbox_unread_idx
  on public.notification_inbox (user_id) where read_at is null;

alter table public.notification_inbox enable row level security;

create policy "notification inbox readable by owner" on public.notification_inbox
  for select using (auth.uid()::text = user_id);
create policy "notification inbox updatable by owner" on public.notification_inbox
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
create policy "notification inbox deletable by owner" on public.notification_inbox
  for delete using (auth.uid()::text = user_id);

-- Real-time sync across web/desktop/mobile.
alter table public.notification_inbox replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notification_inbox'
  ) then
    alter publication supabase_realtime add table public.notification_inbox;
  end if;
end $$;
