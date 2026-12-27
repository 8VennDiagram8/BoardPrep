-- Add repeat and end date to to-do tasks.

alter table public.todos
  add column if not exists repeat text not null default 'none',
  add column if not exists end_date date,
  add column if not exists repeat_days text[];
