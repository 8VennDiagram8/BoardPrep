-- The feedback inbox belongs to studdi.official@gmail.com, not the program admin.

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce((select email from auth.users where id = auth.uid()), ''))
         = 'studdi.official@gmail.com';
$$;
