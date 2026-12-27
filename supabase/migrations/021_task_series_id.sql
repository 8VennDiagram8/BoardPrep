-- Link completed repeating-task occurrences to their series master.
alter table public.todos
  add column if not exists series_id text;
