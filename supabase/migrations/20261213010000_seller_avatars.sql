insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seller-avatars', 'seller-avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']);

create policy seller_avatars_upload_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'seller-avatars'
    and storage.allow_only_operation('object.upload')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  );

create policy seller_avatars_read_own on storage.objects for select to authenticated
  using (
    bucket_id = 'seller-avatars'
    and storage.allow_any_operation(array['object.get_authenticated', 'object.upload'])
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
