-- Store the single program chosen at signup on the user's profile.

alter table public.profiles
  add column if not exists program_id text references public.programs(id) on delete set null,
  add column if not exists is_admin boolean not null default false;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, program_id, is_admin)
  values (
    new.id::text,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    nullif(new.raw_user_meta_data ->> 'program_id', ''),
    lower(coalesce(new.email, '')) = 'venjrd@gmail.com'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Admin access for the designated email even if the profile was created earlier.
update public.profiles
set is_admin = true
where lower(coalesce((select email from auth.users where id = profiles.id::uuid), '')) = 'venjrd@gmail.com';
