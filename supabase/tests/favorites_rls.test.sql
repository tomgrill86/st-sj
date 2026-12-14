begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'favorites-a@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'favorites-b@staesj.invalid');

insert into public.listings (id, seller_id, title, status) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'Published listing', 'published'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Draft listing', 'draft');

set local role anon;
select throws_ok('select * from public.favorites', '42501', null, 'Visitors cannot list favorites');
select throws_ok(
  $$insert into public.favorites (listing_id) values ('10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'Visitors cannot add favorites');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select lives_ok(
  $$insert into public.favorites (listing_id) values ('10000000-0000-4000-8000-000000000001')$$,
  'A can save a published listing');
select results_eq(
  'select user_id, listing_id from public.favorites',
  $$values ('00000000-0000-4000-8000-000000000001'::uuid, '10000000-0000-4000-8000-000000000001'::uuid)$$,
  'A can list the favorite and its owner comes from Auth');
select throws_ok(
  $$insert into public.favorites (listing_id) values ('10000000-0000-4000-8000-000000000001')$$,
  '23505', null, 'A can save the same listing only once');
select throws_ok(
  $$insert into public.favorites (listing_id) values ('10000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'A cannot save an unpublished listing even as its seller');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select is_empty('select * from public.favorites', 'B cannot list A favorites');
select is_empty(
  $$delete from public.favorites where listing_id = '10000000-0000-4000-8000-000000000001' returning listing_id$$,
  'B cannot delete A favorite');
select lives_ok(
  $$insert into public.favorites (listing_id) values ('10000000-0000-4000-8000-000000000001')$$,
  'B can save the same listing independently');
select results_eq(
  'select user_id from public.favorites',
  $$values ('00000000-0000-4000-8000-000000000002'::uuid)$$,
  'B sees only the favorite belonging to B');
select results_eq(
  'delete from public.favorites returning user_id',
  $$values ('00000000-0000-4000-8000-000000000002'::uuid)$$,
  'B can remove their own favorite');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select results_eq(
  'select listing_id from public.favorites',
  $$values ('10000000-0000-4000-8000-000000000001'::uuid)$$,
  'A favorite remains after B removes their own');
select results_eq(
  'delete from public.favorites returning listing_id',
  $$values ('10000000-0000-4000-8000-000000000001'::uuid)$$,
  'A can remove their own favorite');
select is_empty('select * from public.favorites', 'A sees no favorites after removal');

reset role;
select * from finish();
rollback;
