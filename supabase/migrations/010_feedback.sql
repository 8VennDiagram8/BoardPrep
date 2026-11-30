-- Feedback, bug reports, reviews and suggestions from accounts.

create table if not exists public.feedback (
  id         text primary key,
  user_id    text not null,
  user_name  text not null default '',
  user_email text not null default '',
  type       text not null check (type in ('feedback', 'bug', 'review', 'suggestion')),
  subject    text not null,
  message    text not null,
  rating     integer,
  program_id text references public.programs(id) on delete set null,
  status     text not null default 'open' check (status in ('open', 'in-progress', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists feedback_user_idx on public.feedback (user_id, created_at desc);

alter table public.feedback enable row level security;

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()::text
      and (
        p.is_admin
        or lower(coalesce((select email from auth.users where id = auth.uid()), '')) = 'venjrd@gmail.com'
      )
  );
$$;

create policy "users read own feedback" on public.feedback
  for select using (auth.uid()::text = user_id or public.is_current_user_admin());
create policy "users insert feedback" on public.feedback
  for insert with check (auth.uid()::text = user_id);
create policy "admins update feedback" on public.feedback
  for update using (public.is_current_user_admin()) with check (public.is_current_user_admin());
