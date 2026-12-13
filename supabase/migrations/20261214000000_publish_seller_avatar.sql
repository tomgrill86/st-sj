alter table public.seller_profiles
  add column avatar_path text,
  add constraint seller_avatar_owner_path
    check (split_part(avatar_path, '/', 1) = id::text);

grant update (avatar_path) on public.seller_profiles to authenticated;

create index seller_profiles_avatar_path_idx on public.seller_profiles (avatar_path)
  where avatar_path is not null;

create function marketplace_private.validate_seller_avatar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.avatar_path is not null and not exists (
    select 1 from storage.objects
    where bucket_id = 'seller-avatars' and name = new.avatar_path
  ) then
    raise exception 'Seller avatar must exist in Storage' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function marketplace_private.validate_seller_avatar() from public;

create trigger validate_seller_avatar
before insert or update of avatar_path on public.seller_profiles
for each row execute function marketplace_private.validate_seller_avatar();

create policy seller_avatars_read_selected on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'seller-avatars'
    and storage.allow_only_operation('object.get_authenticated')
    and exists (
      select 1 from public.seller_profiles
      where avatar_path = storage.objects.name
    )
  );
