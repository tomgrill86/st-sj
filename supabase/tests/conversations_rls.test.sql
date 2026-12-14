begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'conversation-buyer@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'conversation-seller@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'conversation-other@staesj.invalid');

insert into public.listings (id, seller_id, title, status) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'Published listing', 'published'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'Draft listing', 'draft');

set local role anon;
select throws_ok('select * from public.conversations', '42501', null, 'Visitors cannot read conversations');
select throws_ok(
  $$insert into public.conversations (listing_id, seller_id) values
    ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'Visitors cannot start conversations');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select lives_ok(
  $$insert into public.conversations (listing_id, seller_id) values
    ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  'The buyer can start a conversation about a published listing');
select results_eq(
  'select buyer_id, seller_id from public.conversations',
  $$values ('00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000002'::uuid)$$,
  'The buyer can read the conversation and Auth supplies the buyer ID');
select throws_ok(
  $$insert into public.conversations (listing_id, seller_id) values
    ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')$$,
  '23505', null, 'The same buyer and listing have only one conversation');
select throws_ok(
  $$insert into public.conversations (listing_id, seller_id) values
    ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003')$$,
  '42501', null, 'The buyer can contact only the actual seller of the listing');
select throws_ok(
  $$insert into public.conversations (listing_id, seller_id) values
    ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'The buyer cannot start a conversation about a draft');
select throws_ok(
  $$insert into public.conversations (buyer_id, listing_id, seller_id) values
    ('00000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
     '00000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'Clients cannot set the buyer ID');
select throws_ok(
  $$update public.conversations set seller_id = '00000000-0000-4000-8000-000000000003'$$,
  '42501', null, 'Participants cannot change conversation membership');
select throws_ok('delete from public.conversations', '42501', null, 'Participants cannot delete the conversation row');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select is((select count(*) from public.conversations), 1::bigint, 'The seller can read their conversation');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"role":"admin"}}';
set local role authenticated;
select is_empty('select * from public.conversations', 'A nonparticipant cannot read the conversation even with an admin role');

reset role;
select * from finish();
rollback;
