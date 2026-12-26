-- Add multi-topic organization (topic_ids), keep topic_id for compatibility,
-- ensure pdf_path exists, and configure the 200 MB storage bucket.

alter table public.source_textbooks
  add column if not exists topic_id text,
  add column if not exists topic_ids text[] not null default '{}',
  add column if not exists pdf_path text;

-- Backfill topic_ids from legacy single topic_id values.
update public.source_textbooks
set topic_ids = array[topic_id]
where topic_id is not null
  and (topic_ids is null or array_length(topic_ids, 1) is null);

create index if not exists source_textbooks_program_topic_idx
  on public.source_textbooks (user_id, program_id, topic_id);

create index if not exists source_textbooks_topic_ids_idx
  on public.source_textbooks using gin (topic_ids);

-- Private bucket for uploaded source textbook PDFs (200 MB max per file).
-- Note: Supabase Free plan enforces a 50 MB project-wide file size limit;
-- raise the Global File Size Limit in Storage Settings on Pro+ for files up to 200 MB.
insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('studdi-textbooks', 'studdi-textbooks', false, array['application/pdf'], 209715200)
on conflict (id) do update
  set file_size_limit = 209715200,
      allowed_mime_types = array['application/pdf'];
