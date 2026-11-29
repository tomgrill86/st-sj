create schema marketplace_private;
revoke all on schema marketplace_private from public;
grant usage on schema marketplace_private to authenticated;

-- app_metadata is maintained by the Auth administrator, unlike user_metadata.
create function marketplace_private.is_admin()
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false);
$$;

revoke all on function marketplace_private.is_admin() from public;
grant execute on function marketplace_private.is_admin() to authenticated;

create table public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  parent_id uuid references public.categories(id) on delete set null,
  description text,
  icon text,
  listing_type text not null default 'any' check (listing_type in ('good', 'service', 'any')),
  sort_order integer not null default 0
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 140),
  description text,
  listing_type text not null default 'good' check (listing_type in ('good', 'service')),
  price_minor bigint check (price_minor >= 0),
  currency text not null default 'NOK' check (currency ~ '^[A-Z]{3}$'),
  condition text not null default 'not_applicable'
    check (condition in ('new', 'like_new', 'used', 'refurbished', 'not_applicable')),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'sold', 'closed', 'removed')),
  location text,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index listings_seller_idx on public.listings (seller_id);
create index listings_category_idx on public.listings (category_id);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.listings enable row level security;

revoke all on public.profiles, public.categories, public.listings from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (display_name), update (display_name) on public.profiles to authenticated;
grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;
grant select on public.listings to anon, authenticated;
grant insert (category_id, title, description, listing_type, price_minor, currency, condition, status, location, tags),
      update (category_id, title, description, listing_type, price_minor, currency, condition, status, location, tags),
      delete on public.listings to authenticated;

create policy profiles_read_self on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_create_self on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy categories_read_public on public.categories
  for select to anon, authenticated using (true);
create policy categories_manage_admin on public.categories
  for all to authenticated
  using ((select marketplace_private.is_admin()))
  with check ((select marketplace_private.is_admin()));

create policy listings_read_public on public.listings
  for select to anon, authenticated using (status = 'published');
create policy listings_read_owner_or_admin on public.listings
  for select to authenticated
  using (seller_id = (select auth.uid()) or (select marketplace_private.is_admin()));

create policy listings_create_owner on public.listings
  for insert to authenticated
  with check (seller_id = (select auth.uid()) and status in ('draft', 'published'));

create policy listings_update_owner_or_admin on public.listings
  for update to authenticated
  using ((seller_id = (select auth.uid()) and status <> 'removed') or (select marketplace_private.is_admin()))
  with check ((seller_id = (select auth.uid()) and status <> 'removed') or (select marketplace_private.is_admin()));

create policy listings_delete_owner_or_admin on public.listings
  for delete to authenticated
  using ((seller_id = (select auth.uid()) and status <> 'removed') or (select marketplace_private.is_admin()));
