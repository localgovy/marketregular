-- Account delete must be able to remove the profile. Purchases and invites
-- keep their rows; the owner link becomes null.

alter table public.purchases
  drop constraint if exists purchases_buyer_id_fkey;

alter table public.purchases
  add constraint purchases_buyer_id_fkey
  foreign key (buyer_id) references public.profiles (id) on delete set null;

alter table public.market_vendor_invites
  alter column sent_by drop not null;

alter table public.market_vendor_invites
  drop constraint if exists market_vendor_invites_sent_by_fkey;

alter table public.market_vendor_invites
  add constraint market_vendor_invites_sent_by_fkey
  foreign key (sent_by) references public.profiles (id) on delete set null;

-- A deleted account may leave a purchase with neither buyer nor guest email.
alter table public.purchases
  drop constraint if exists purchases_buyer_or_guest;

alter table public.purchases
  add constraint purchases_buyer_or_guest
  check (
    buyer_id is not null
    or (guest_email is not null and char_length(btrim(guest_email)) between 3 and 254)
    or (buyer_id is null and guest_email is null)
  );
