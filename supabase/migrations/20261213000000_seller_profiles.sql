-- Only fields a seller chooses to publish belong in this table.
create table public.seller_profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80)
);

alter table public.seller_profiles enable row level security;

revoke all on public.seller_profiles from public, anon, authenticated;
grant select on public.seller_profiles to anon, authenticated;
grant insert (display_name), update (display_name) on public.seller_profiles to authenticated;

create policy seller_profiles_read_public on public.seller_profiles
  for select to anon, authenticated using (true);
create policy seller_profiles_create_self on public.seller_profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy seller_profiles_update_self on public.seller_profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
