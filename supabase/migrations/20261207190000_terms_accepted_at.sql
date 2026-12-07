-- The moment this account agreed to the current terms. Service role writes it.
alter table public.profiles
  add column if not exists terms_accepted_at timestamptz;
