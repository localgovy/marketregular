-- The password lock reads the live account flag, not a stale access token.
-- Handle checks must see every username. The profile select policy hides
-- accounts that have not posted, so a direct read reports those handles as free.

create or replace function public.password_change_pending()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select (raw_app_meta_data ->> 'must_set_password') = 'true'
      from auth.users
      where id = (select auth.uid())
    ),
    false
  );
$$;

revoke all on function public.password_change_pending() from public, anon, authenticated;

create or replace function public.username_is_taken(p_username text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where username = lower(btrim(p_username))
      and id is distinct from (select auth.uid())
  );
$$;

revoke all on function public.username_is_taken(text) from public, anon, authenticated;
grant execute on function public.username_is_taken(text) to authenticated;
