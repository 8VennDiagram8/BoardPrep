-- Allow the new programs to use distinct accent colours.

alter table public.programs drop constraint if exists programs_accent_check;
alter table public.programs add constraint programs_accent_check
  check (accent in ('indigo', 'cyan', 'emerald', 'amber', 'rose'));
