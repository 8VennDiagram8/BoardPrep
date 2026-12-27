-- Persist account preferences on the profile so web and mobile share the same
-- settings on load and receive live updates through the realtime publication.
alter table public.profiles
  add column if not exists settings jsonb not null default '{}'::jsonb;
