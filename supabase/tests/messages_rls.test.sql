begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'messages-buyer@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'messages-seller@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'messages-other@staesj.invalid');

insert into public.conversations (id, buyer_id, seller_id) values
  ('10000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002');

-- Synthetic envelope bytes for policy tests. Cryptographic round trips are tested by npm test.
create function pg_temp.send_envelope(id uuid, nonce text default 'AAAAAAAAAAAAAAAA')
returns void language sql as $$
  insert into public.messages (message_id, conversation_id, sequence_number, version, iv, ciphertext)
  values (id, '10000000-0000-4000-8000-000000000001', 1, 1, nonce, 'AAAAAAAAAAAAAAAAAAAAAA==');
$$;

set local role anon;
select throws_ok('select * from public.messages', '42501', null, 'Visitors cannot read messages');
select throws_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'Visitors cannot send messages');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select lives_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000001')$$,
  'The buyer can store an envelope');
select results_eq(
  'select sender_id from public.messages',
  $$values ('00000000-0000-4000-8000-000000000001'::uuid)$$,
  'Auth supplies the sender ID');
select throws_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000001')$$,
  '23505', null, 'Message IDs are unique');
select throws_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000003', 'invalid')$$,
  '23514', null, 'Envelopes require a 12-byte base64 IV');
select throws_ok(
  $$insert into public.messages (message_id, conversation_id, sender_id, sequence_number, version, iv, ciphertext)
    values ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002', 1, 1, 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAA==')$$,
  '42501', null, 'Clients cannot assign a sender ID');
select throws_ok(
  $$update public.messages set ciphertext = 'BBBBBBBBBBBBBBBBBBBBBB=='$$,
  '42501', null, 'Participants cannot rewrite stored envelopes');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select results_eq(
  'select ciphertext from public.messages',
  $$values ('AAAAAAAAAAAAAAAAAAAAAA=='::text)$$,
  'The seller can read the buyer envelope');
select lives_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000002')$$,
  'The seller can send a reply');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"role":"admin"}}';
set local role authenticated;
select is_empty('select * from public.messages', 'Nonparticipants cannot read envelopes');
select throws_ok(
  $$select pg_temp.send_envelope('20000000-0000-4000-8000-000000000003')$$,
  '42501', null, 'Nonparticipants cannot send envelopes');

reset role;
select * from finish();
rollback;
