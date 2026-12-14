create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  buyer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (buyer_id <> seller_id),
  unique (listing_id, buyer_id)
);

create index conversations_buyer_idx on public.conversations (buyer_id);
create index conversations_seller_idx on public.conversations (seller_id);

alter table public.conversations enable row level security;
revoke all on public.conversations from public, anon, authenticated;
grant select on public.conversations to authenticated;
grant insert (listing_id, seller_id) on public.conversations to authenticated;

create policy conversations_read_participant on public.conversations
  for select to authenticated using ((select auth.uid()) in (buyer_id, seller_id));

create policy conversations_start_with_listing_seller on public.conversations
  for insert to authenticated with check (
    buyer_id = (select auth.uid())
    and exists (
      select 1 from public.listings
      where listings.id = conversations.listing_id
        and listings.seller_id = conversations.seller_id
        and listings.status = 'published'
    )
  );
