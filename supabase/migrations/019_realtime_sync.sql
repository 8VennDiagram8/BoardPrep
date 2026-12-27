-- Enable real-time sync between the web app and mobile PWA.
-- Add every synced table to the Supabase Realtime publication idempotently.
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'programs', 'subjects', 'topics', 'questions', 'flashcards',
    'profiles', 'attempts', 'exam_dates', 'todos', 'events',
    'study_sessions', 'study_targets', 'notes', 'feedback', 'source_textbooks'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- Realtime filters on user_id / id must be able to match the old row for
-- UPDATE and DELETE events, which requires full replica identity.
alter table public.profiles         replica identity full;
alter table public.attempts         replica identity full;
alter table public.exam_dates       replica identity full;
alter table public.todos            replica identity full;
alter table public.events           replica identity full;
alter table public.study_sessions   replica identity full;
alter table public.study_targets    replica identity full;
alter table public.notes            replica identity full;
alter table public.feedback         replica identity full;
alter table public.source_textbooks replica identity full;
