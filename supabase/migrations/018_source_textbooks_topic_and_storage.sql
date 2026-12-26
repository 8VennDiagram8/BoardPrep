-- Add topic organization, ensure pdf_path exists, and configure the 200 MB storage bucket.

alter table public.source_textbooks
  add column if not exists topic_id text,
  add column if not exists pdf_path text;

create index if not exists source_textbooks_program_topic_idx
  on public.source_textbooks (user_id, program_id, topic_id);

-- Private bucket for uploaded source textbook PDFs (200 MB max per file).
-- Note: Supabase Free plan enforces a 50 MB project-wide file size limit;
-- raise the Global File Size Limit in Storage Settings on Pro+ for files up to 200 MB.
insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('studdi-textbooks', 'studdi-textbooks', false, array['application/pdf'], 209715200)
on conflict (id) do update
  set file_size_limit = 209715200,
      allowed_mime_types = array['application/pdf'];
