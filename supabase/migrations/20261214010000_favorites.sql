create table public.favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index favorites_listing_idx on public.favorites (listing_id);

alter table public.favorites enable row level security;
revoke all on public.favorites from public, anon, authenticated;
grant select, delete on public.favorites to authenticated;
grant insert (listing_id) on public.favorites to authenticated;

create policy favorites_read_self on public.favorites
  for select to authenticated using (user_id = (select auth.uid()));

create policy favorites_add_self on public.favorites
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.listings
      where id = favorites.listing_id and status = 'published'
    )
  );

create policy favorites_remove_self on public.favorites
  for delete to authenticated using (user_id = (select auth.uid()));
