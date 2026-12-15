-- Labels with colours and drag ordering for study notes.

alter table public.notes
  add column if not exists label text not null default '',
  add column if not exists label_color text not null default '#6366f1',
  add column if not exists position integer not null default 0;
