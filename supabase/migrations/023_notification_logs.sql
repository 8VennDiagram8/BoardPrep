-- Store the content of delivered push notifications so the in-app notification
-- history can show reminders that arrived while the PWA was closed.

alter table public.push_notification_log
  add column if not exists title text,
  add column if not exists body  text,
  add column if not exists tag   text,
  add column if not exists url   text;
