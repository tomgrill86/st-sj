begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(22);

create function pg_temp.affected_rows(statement text) returns bigint
language plpgsql
as $$
declare
  affected bigint;
begin
  execute statement;
  get diagnostics affected = row_count;
  return affected;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'a@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'b@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'admin@staesj.invalid');

insert into public.profiles (id, display_name) values
  ('00000000-0000-4000-8000-000000000002', 'B');
insert into public.categories (name, slug) values ('Utstyr', 'utstyr');
insert into public.listings (seller_id, title, status) values
  ('00000000-0000-4000-8000-000000000002', 'B privat annonse', 'draft'),
  ('00000000-0000-4000-8000-000000000002', 'B offentlig annonse', 'published'),
  ('00000000-0000-4000-8000-000000000002', 'B stoppet annonse', 'removed');

set local role anon;
select results_eq('select title from public.listings', $$values ('B offentlig annonse'::text)$$,
  'Visitors see published listings only');
select is((select count(*) from public.categories), 1::bigint, 'Visitors can read categories');
select throws_ok('select * from public.profiles', '42501', null, 'Visitors cannot read private profiles');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","user_metadata":{"role":"admin"}}';
set local role authenticated;
select is((select count(*) from public.listings where status = 'draft'), 0::bigint,
  'A cannot see B draft, including with user-editable admin metadata');
select is((select count(*) from public.profiles), 0::bigint, 'A cannot see B profile');
select is(
  pg_temp.affected_rows($$update public.profiles set display_name = 'Changed' where display_name = 'B'$$), 0::bigint,
  'A cannot change B profile');
select lives_ok($$insert into public.profiles (display_name) values ('A')$$, 'A can create own profile');
select is(
  pg_temp.affected_rows($$update public.profiles set display_name = 'A updated'$$),
  1::bigint, 'A can update own profile');
select throws_ok(
  $$insert into public.profiles (id, display_name) values ('00000000-0000-4000-8000-000000000003', 'Forged')$$,
  '42501', null, 'A cannot set a different profile owner');
select is(
  pg_temp.affected_rows($$update public.listings set title = 'Taken over' where title = 'B offentlig annonse'$$), 0::bigint,
  'A cannot update B published listing');
select is(
  pg_temp.affected_rows($$delete from public.listings where title = 'B offentlig annonse'$$), 0::bigint,
  'A cannot delete B published listing');
select throws_ok(
  $$insert into public.listings (title, seller_id) values ('Forged listing', '00000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'A cannot supply B identity as seller');
select throws_ok(
  $$insert into public.categories (name, slug) values ('Forged category', 'forged')$$,
  '42501', null, 'A cannot create categories');
select lives_ok($$insert into public.listings (title) values ('A eget utkast')$$, 'A can create own draft');
select results_eq(
  $$select seller_id, status from public.listings where title = 'A eget utkast'$$,
  $$values ('00000000-0000-4000-8000-000000000001'::uuid, 'draft'::text)$$,
  'Owner comes from Auth and listing defaults to draft');
select throws_ok(
  $$update public.listings set status = 'removed' where title = 'A eget utkast'$$,
  '42501', null, 'A cannot assign a moderation status');
select is(
  pg_temp.affected_rows($$update public.listings set status = 'published' where title = 'A eget utkast'$$),
  1::bigint, 'A can publish own draft');
select is(
  pg_temp.affected_rows($$delete from public.listings where title = 'A eget utkast'$$),
  1::bigint, 'A can delete own listing');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select is((select count(*) from public.listings where status = 'draft'), 1::bigint, 'B can see own draft');
select is(
  pg_temp.affected_rows($$update public.listings set status = 'published' where status = 'removed'$$), 0::bigint,
  'B cannot republish a moderated listing');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"role":"admin"}}';
set local role authenticated;
select is((select count(*) from public.listings where status = 'draft'), 1::bigint, 'Admin can see B draft');
select lives_ok($$insert into public.categories (name, slug) values ('Admin kategori', 'admin')$$,
  'Admin can manage categories');

reset role;
select * from finish();
rollback;
