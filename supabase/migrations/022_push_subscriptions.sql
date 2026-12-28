-- Web Push subscriptions so reminders are delivered even when the PWA is closed.
-- Each row belongs to one browser/device of one signed-in account.

create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     text not null,
  p256dh      text not null,
  auth        text not null,
  timezone    text not null default 'UTC',
  user_agent  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy "push subscriptions readable by owner" on public.push_subscriptions
  for select using (auth.uid()::text = user_id);
create policy "push subscriptions insertable by owner" on public.push_subscriptions
  for insert with check (auth.uid()::text = user_id);
create policy "push subscriptions updatable by owner" on public.push_subscriptions
  for update using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
create policy "push subscriptions deletable by owner" on public.push_subscriptions
  for delete using (auth.uid()::text = user_id);

-- Deduplicates scheduled reminders across cron runs (one notification per key).
create table if not exists public.push_notification_log (
  key       text primary key,
  user_id   text not null,
  sent_at   timestamptz not null default now()
);

create index if not exists push_notification_log_sent_idx on public.push_notification_log (sent_at);

alter table public.push_notification_log enable row level security;

create policy "push notification log readable by owner" on public.push_notification_log
  for select using (auth.uid()::text = user_id);
create policy "push notification log deletable by owner" on public.push_notification_log
  for delete using (auth.uid()::text = user_id);
