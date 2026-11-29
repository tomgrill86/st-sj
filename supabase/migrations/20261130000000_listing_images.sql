-- Unpublished images are readable only by their uploader.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-images', 'listing-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

alter table public.listings add column image_paths text[] not null default '{}',
  add constraint listing_images_limit check (cardinality(image_paths) <= 8);

grant insert (image_paths), update (image_paths) on public.listings to authenticated;

create index listings_public_image_paths on public.listings using gin (image_paths)
  where status = 'published';

create policy listing_images_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'listing-images'
    and storage.allow_only_operation('object.upload')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  );

create policy listing_images_read_owner on storage.objects for select to authenticated
  using (
    bucket_id = 'listing-images'
    and storage.allow_any_operation(array['object.get_authenticated', 'object.upload'])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy listing_images_read_published on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'listing-images'
    and storage.allow_only_operation('object.get_authenticated')
    and exists (
      select 1 from public.listings
      where status = 'published' and image_paths @> array[storage.objects.name]
    )
  );

create function marketplace_private.validate_listing_images()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from unnest(new.image_paths) as images(path)
    where path is null
       or split_part(path, '/', 1) <> new.seller_id::text
       or not exists (
         select 1 from storage.objects
         where bucket_id = 'listing-images' and name = path
       )
  ) then
    raise exception 'Listing images must belong to the seller and exist in Storage' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function marketplace_private.validate_listing_images() from public;

create trigger validate_listing_images
before insert or update of image_paths on public.listings
for each row execute function marketplace_private.validate_listing_images();
