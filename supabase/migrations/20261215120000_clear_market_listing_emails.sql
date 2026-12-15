-- Seeded market inboxes were on the public page. An email shows there only
-- after an admin or owner saves one. Leave vendors.email alone: those
-- addresses were saved on purpose.
--
-- Skip the updated_at trigger so this clear does not mark every market as
-- newly edited.

alter table public.markets disable trigger markets_updated_at;

update public.markets
set email = null
where email is not null;

alter table public.markets enable trigger markets_updated_at;
