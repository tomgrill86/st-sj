begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'seller-a@staesj.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'seller-b@staesj.invalid');
insert into public.profiles (id, display_name) values
  ('00000000-0000-4000-8000-000000000001', 'Privat A'),
  ('00000000-0000-4000-8000-000000000002', 'Privat B');
insert into public.seller_profiles (id, display_name) values
  ('00000000-0000-4000-8000-000000000002', 'Offentlig B');

set local role anon;
select results_eq('select display_name from public.seller_profiles',
  $$values ('Offentlig B'::text)$$, 'Visitors see explicitly published names only');
select throws_ok('select * from public.profiles', '42501', null,
  'Visitors cannot read private profiles');
select throws_ok($$insert into public.seller_profiles (display_name) values ('Besøkende')$$,
  '42501', null, 'Visitors cannot create seller profiles');

reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select lives_ok($$insert into public.seller_profiles (display_name) values ('Offentlig A')$$,
  'A can create an own public seller profile');
select results_eq($$select id from public.seller_profiles where display_name = 'Offentlig A'$$,
  $$values ('00000000-0000-4000-8000-000000000001'::uuid)$$,
  'The seller id comes from the authenticated account');
select lives_ok($$update public.seller_profiles set display_name = 'Ny offentlig A'
  where id = auth.uid()$$, 'A can update an own public name');
select results_eq($$select display_name from public.seller_profiles where id = auth.uid()$$,
  $$values ('Ny offentlig A'::text)$$, 'The new public name is stored');
select lives_ok($$update public.seller_profiles set display_name = 'Endret B'
  where id = '00000000-0000-4000-8000-000000000002'$$,
  'RLS filters out B profile from updates by A');
select results_eq($$select display_name from public.seller_profiles
  where id = '00000000-0000-4000-8000-000000000002'$$,
  $$values ('Offentlig B'::text)$$, 'B public name stays unchanged');

reset role;
select * from finish();
rollback;
