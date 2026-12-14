create table public.messages (
  message_id uuid primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sequence_number bigint not null check (sequence_number between 0 and 9007199254740991),
  version integer not null check (version = 1),
  iv text not null check (iv ~ '^[A-Za-z0-9+/]{16}$'),
  ciphertext text not null check (
    char_length(ciphertext) between 24 and 65536
    and char_length(ciphertext) % 4 = 0
    and ciphertext ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  ratchet_header text not null default '' check (ratchet_header = ''),
  created_at timestamptz not null default now()
);

create index messages_conversation_idx on public.messages (conversation_id, created_at, message_id);
create index messages_sender_idx on public.messages (sender_id);

alter table public.messages enable row level security;
revoke all on public.messages from public, anon, authenticated;
grant select on public.messages to authenticated;
grant insert (message_id, conversation_id, sequence_number, version, iv, ciphertext, ratchet_header)
  on public.messages to authenticated;

-- The conversations policy permits reads only to the buyer and seller.
create policy messages_read_participant on public.messages
  for select to authenticated using (
    exists (select 1 from public.conversations where id = messages.conversation_id)
  );

create policy messages_send_participant on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and exists (select 1 from public.conversations where id = messages.conversation_id)
  );
