update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/webp'] where id = 'room-photos' and not public;
create policy room_photo_read on storage.objects for select to authenticated using (
  bucket_id = 'room-photos' and split_part(name,'/',1) in (select id::text from public.projects where owner_id = (select auth.uid()))
);
create policy room_photo_add on storage.objects for insert to authenticated with check (
  bucket_id = 'room-photos' and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]webp$'
  and split_part(name,'/',1) in (select id::text from public.projects where owner_id = (select auth.uid()) and not archived)
);
create policy room_photo_remove on storage.objects for delete to authenticated using (
  bucket_id = 'room-photos' and split_part(name,'/',1) in (select id::text from public.projects where owner_id = (select auth.uid()) and not archived)
);
