import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createSupabaseMarketplace } from '../../src/lib/supabaseMarketplace.js';
import { createSessionState, deriveMessageKey, generateIdentityKeyPair, openMessage, sealMessage } from '../../src/lib/e2ee/index.js';

const api = 'http://127.0.0.1:54321';
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const avatarPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC', 'base64');

async function request(path, { key = anonKey, token = key, method = 'GET', body } = {}) {
  const response = await fetch(new URL(path, api), {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function expectStatus(response, status, action) {
  assert.equal(response.status, status, action);
  return response.body;
}

function rest(table, query) {
  return '/rest/v1/' + table + '?' + new URLSearchParams(query);
}

test('marketplace REST enforces RLS for anonymous, A and B', { timeout: 90000 }, async (t) => {
  assert.ok(anonKey && serviceRoleKey, 'Set the keys from the disposable local Supabase CLI stack');

  // The service role is restricted to synthetic fixture setup and cleanup.
  const fixture = (path, options = {}) => request(path, { ...options, key: serviceRoleKey });
  const fixtureUsers = [];
  let categoryId;
  let avatarPath;
  t.after(async () => {
    if (avatarPath) {
      expectStatus(await fixture('/storage/v1/object/seller-avatars', {
        method: 'DELETE', body: { prefixes: [avatarPath] },
      }), 200, 'Delete synthetic avatar before deleting its owner');
    }
    const deletes = fixtureUsers.map((id) =>
      fixture('/auth/v1/admin/users/' + id, { method: 'DELETE' }).then((response) => {
        expectStatus(response, 200, 'Delete synthetic Auth user and owned rows');
      }));
    if (categoryId) {
      deletes.push(fixture(rest('categories', { id: 'eq.' + categoryId }), { method: 'DELETE' }).then((response) => {
        expectStatus(response, 200, 'Delete synthetic category');
      }));
    }
    const errors = (await Promise.allSettled(deletes)).filter((result) => result.status === 'rejected');
    if (errors.length) throw new AggregateError(errors.map(({ reason }) => reason), 'Synthetic cleanup failed');
  });

  async function createUser() {
    const email = 'marketplace-' + randomUUID() + '@staesj.invalid';
    const password = 'Test-' + randomUUID();
    const created = await fixture('/auth/v1/admin/users', {
      method: 'POST', body: { email, password, email_confirm: true },
    });
    assert.ok([200, 201].includes(created.status), 'Create a synthetic Auth user');
    assert.ok(created.body?.id, 'Synthetic Auth user has a UUID');
    fixtureUsers.push(created.body.id);
    const signedIn = expectStatus(await request('/auth/v1/token?grant_type=password', {
      method: 'POST', body: { email, password },
    }), 200, 'Sign in as a synthetic user');
    assert.equal(signedIn.user.id, created.body.id);
    assert.ok(signedIn.access_token, 'Sign-in yields a user access token');
    return { id: created.body.id, token: signedIn.access_token };
  }

  const [a, b] = await Promise.all([createUser(), createUser()]);
  assert.notEqual(a.id, b.id);
  avatarPath = a.id + '/' + randomUUID() + '.png';
  const avatarRequest = (token = anonKey, upload = false) => fetch(
    api + '/storage/v1/object/' + (upload ? '' : 'authenticated/') + 'seller-avatars/' + avatarPath,
    {
      method: upload ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { apikey: anonKey, Authorization: 'Bearer ' + token, ...(upload && { 'Content-Type': 'image/png' }) },
      body: upload ? avatarPng : undefined,
    },
  );
  assert.ok([400, 401, 403].includes((await avatarRequest(b.token, true)).status),
    'B cannot upload to A avatar folder');
  assert.ok((await avatarRequest(a.token, true)).ok, 'A can upload an avatar to their own folder');
  const ownerAvatar = await avatarRequest(a.token);
  assert.equal(ownerAvatar.status, 200, 'A can read their uploaded avatar');
  assert.deepEqual(Buffer.from(await ownerAvatar.arrayBuffer()), avatarPng);
  for (const token of [anonKey, b.token]) {
    assert.ok([400, 401, 403, 404].includes((await avatarRequest(token)).status),
      'Visitors and other accounts cannot read an unpublished avatar');
  }

  const [category] = expectStatus(await fixture(rest('categories', { select: 'id,name' }), {
    method: 'POST', body: { name: 'Syntetisk kategori', slug: 'test-' + randomUUID() },
  }), 201, 'Create synthetic category');
  categoryId = category.id;
  assert.ok(categoryId);

  const categoryPath = rest('categories', { id: 'eq.' + categoryId, select: 'id,name' });
  const readProfile = (id) => rest('profiles', { id: 'eq.' + id, select: 'id,display_name' });
  const readListing = (id) => rest('listings', { id: 'eq.' + id, select: 'id,seller_id,title,status' });
  assert.deepEqual(expectStatus(await request(categoryPath), 200, 'Anonymous can read categories'), [category]);

  for (const [user, label] of [[a, 'A'], [b, 'B']]) {
    const own = { token: user.token };
    const displayName = 'Test ' + label;
    assert.deepEqual(expectStatus(await request(rest('profiles', { select: 'id,display_name' }), {
      ...own, method: 'POST', body: { display_name: displayName },
    }), 201, 'User creates a profile under their own Auth identity'), [{ id: user.id, display_name: displayName }]);

    const title = 'Syntetisk annonse ' + label;
    const [draft] = expectStatus(await request(rest('listings', { select: 'id,seller_id,title,status' }), {
      ...own, method: 'POST', body: { title, category_id: categoryId },
    }), 201, 'User creates a draft');
    assert.ok(draft?.id);
    assert.equal(draft.seller_id, user.id, 'PostgreSQL derives seller_id from the Auth token');
    assert.equal(draft.status, 'draft');
    user.draft = draft;
    assert.deepEqual(expectStatus(await request(readListing(draft.id), own), 200, 'Owner reads own draft'), [draft]);
    assert.deepEqual(expectStatus(await request(readListing(draft.id)), 200, 'Anonymous cannot read a draft'), []);
  }

  const anonymousProfile = await request(readProfile(a.id));
  assert.ok([401, 403].includes(anonymousProfile.status), 'Anonymous cannot access private profiles');

  const publicProfiles = rest('seller_profiles', {});
  const publicSeller = rest('seller_profiles', { id: 'eq.' + a.id });
  assert.deepEqual(expectStatus(await request(publicSeller), 200,
    'A private profile does not create a public seller profile'), []);

  const publishedName = { id: a.id, display_name: 'Offentlig testselger', avatar_path: null };
  assert.deepEqual(expectStatus(await request(publicProfiles, {
    token: a.token, method: 'POST', body: { display_name: publishedName.display_name },
  }), 201, 'A explicitly publishes an own seller name'), [publishedName]);
  for (const identity of [{}, { token: b.token }]) {
    assert.deepEqual(expectStatus(await request(publicSeller, identity), 200,
      'The public REST response contains only public seller fields'), [publishedName]);
  }

  const updatedName = { ...publishedName, display_name: 'Oppdatert testselger' };
  assert.deepEqual(expectStatus(await request(publicSeller, {
    token: a.token, method: 'PATCH', body: { display_name: updatedName.display_name },
  }), 200, 'A can edit an own public seller name'), [updatedName]);
  assert.deepEqual(expectStatus(await request(publicSeller), 200,
    'Anonymous readers see the updated public seller name'), [updatedName]);
  assert.deepEqual(expectStatus(await request(readProfile(a.id), { token: a.token }), 200,
    'Publishing and editing the seller name leave the private name intact'), [{ id: a.id, display_name: 'Test A' }]);

  const selectAvatar = (path) => request(publicSeller, {
    token: a.token, method: 'PATCH', body: { avatar_path: path },
  });
  expectStatus(await selectAvatar(a.id + '/' + randomUUID() + '.png'), 400,
    'A cannot select a file that has not been uploaded');
  assert.deepEqual(expectStatus(await selectAvatar(avatarPath), 200, 'A selects their uploaded avatar'),
    [{ ...updatedName, avatar_path: avatarPath }]);
  assert.deepEqual(expectStatus(await request(publicSeller), 200, 'The public profile exposes the selected avatar'),
    [{ ...updatedName, avatar_path: avatarPath }]);
  for (const token of [anonKey, b.token]) {
    const selectedAvatar = await avatarRequest(token);
    assert.equal(selectedAvatar.status, 200, 'A selected avatar is publicly readable');
    assert.deepEqual(Buffer.from(await selectedAvatar.arrayBuffer()), avatarPng);
  }
  assert.deepEqual(expectStatus(await selectAvatar(null), 200, 'A removes the avatar from their public profile'),
    [updatedName]);
  for (const token of [anonKey, b.token]) {
    assert.ok([400, 401, 403, 404].includes((await avatarRequest(token)).status),
      'Removing the avatar reference restores owner-only reads');
  }
  assert.equal((await avatarRequest(a.token)).status, 200, 'The owner can still read the unlinked avatar');

  for (const [owner, other] of [[a, b], [b, a]]) {
    const path = readListing(owner.draft.id);
    const otherIdentity = { token: other.token };
    assert.deepEqual(expectStatus(await request(readProfile(owner.id), otherIdentity), 200,
      'Another user cannot see a private profile'), []);
    assert.deepEqual(expectStatus(await request(path, otherIdentity), 200,
      'Another user cannot see a draft'), []);

    const published = { ...owner.draft, status: 'published' };
    assert.deepEqual(expectStatus(await request(path, {
      token: owner.token, method: 'PATCH', body: { status: 'published' },
    }), 200, 'Owner can publish'), [published]);

    assert.deepEqual(expectStatus(await request(path), 200, 'Anonymous can read a published listing'), [published]);
    assert.deepEqual(expectStatus(await request(path, otherIdentity), 200,
      'Another user can read a published listing'), [published]);

    if (owner === a) {
      const marketFor = (user) => createSupabaseMarketplace(api, anonKey, async () => ({
        user: { id: user.id }, access_token: user.token,
      }));
      await t.test('encrypted message survives Supabase REST round trip between participants', async () => {
        const buyerMarket = marketFor(b);
        const sellerMarket = marketFor(a);
        const conversation = await buyerMarket.startConversation(b.id, published.id, a.id);
        assert.equal(conversation.buyer_id, b.id);
        assert.equal(conversation.seller_id, a.id);
        assert.deepEqual(await buyerMarket.startConversation(b.id, published.id, a.id), conversation,
          'Opening the same listing reuses the conversation');
        const inboxRow = { ...conversation, listings: { title: published.title } };
        assert.deepEqual(await buyerMarket.conversations(b.id), [inboxRow]);
        assert.deepEqual(await sellerMarket.conversations(a.id), [inboxRow]);

        const buyerKeys = generateIdentityKeyPair();
        const sellerKeys = generateIdentityKeyPair();
        const keyFor = async (mine, theirs, myUser, theirUser) => deriveMessageKey(await createSessionState({
          mySecretKey: mine.secretKey,
          myPublicKey: mine.publicKey,
          theirPublicKey: theirs.publicKey,
          conversationId: conversation.id,
          myUserId: myUser.id,
          theirUserId: theirUser.id,
        }));
        const plaintext = 'Syntetisk melding: Er annonsen fortsatt tilgjengelig?';
        const envelope = await sealMessage({
          conversation_id: conversation.id, sender_id: b.id, sequence_number: 1,
          plaintext, key: await keyFor(buyerKeys, sellerKeys, b, a),
        });
        const messages = rest('messages', { conversation_id: 'eq.' + conversation.id });
        const stored = await buyerMarket.storeMessageEnvelope(b.id, envelope);
        assert.equal(stored.sender_id, b.id, 'Auth supplies the same sender ID the client encrypted with');

        const [received] = await sellerMarket.messageEnvelopes(a.id, conversation.id);
        assert.equal(received.message_id, envelope.message_id);
        assert.equal(received.ciphertext, envelope.ciphertext);
        assert.equal(JSON.stringify(received).includes(plaintext), false);
        const opened = await openMessage({
          envelope: received, expectedConversationId: conversation.id, expectedSenderId: b.id,
          key: await keyFor(sellerKeys, buyerKeys, a, b),
        });
        assert.equal(opened.plaintext, plaintext);

        const outsider = await createUser();
        const outsiderMarket = marketFor(outsider);
        assert.deepEqual(await outsiderMarket.conversations(outsider.id), []);
        assert.deepEqual(await outsiderMarket.messageEnvelopes(outsider.id, conversation.id), [],
          'An account outside the conversation receives no envelopes');
        assert.ok([401, 403].includes((await request(messages)).status), 'Anonymous users cannot read the envelope');
      });

      const aMarket = marketFor(a);
      const bMarket = marketFor(b);
      await aMarket.addFavorite(a.id, published.id);
      await aMarket.addFavorite(a.id, published.id);
      const favoriteIds = async (market, user) => (await market.favorites(user.id)).map((row) => row.listing_id);
      assert.deepEqual(await favoriteIds(aMarket, a), [published.id], 'Duplicate saves leave one favorite');
      assert.deepEqual(await favoriteIds(bMarket, b), [], 'B cannot read A favorites');
      await bMarket.removeFavorite(b.id, published.id);
      assert.deepEqual(await favoriteIds(aMarket, a), [published.id], 'B cannot remove A favorite');
      await bMarket.addFavorite(b.id, published.id);
      await aMarket.removeFavorite(a.id, published.id);
      assert.deepEqual(await favoriteIds(aMarket, a), [], 'A can remove their own favorite');
      assert.deepEqual(await favoriteIds(bMarket, b), [published.id], 'B can save the same listing independently');
      await bMarket.removeFavorite(b.id, published.id);

      for (const options of [{}, { method: 'POST', body: { listing_id: published.id } }]) {
        const response = await request(rest('favorites', {}), options);
        assert.ok([401, 403].includes(response.status), 'Anonymous clients cannot read or create favorites');
      }
    }

    assert.deepEqual(expectStatus(await request(path, {
      ...otherIdentity, method: 'PATCH', body: { title: 'Endring fra annen bruker' },
    }), 200, 'Cross-user update has no visible target'), []);
    assert.deepEqual(expectStatus(await request(path, {
      ...otherIdentity, method: 'DELETE',
    }), 200, 'Cross-user delete has no visible target'), []);
    const anonymousWrite = await request(path, { method: 'PATCH', body: { title: 'Anonym endring' } });
    assert.ok([401, 403].includes(anonymousWrite.status), 'Anonymous cannot update a published listing');
    assert.deepEqual(expectStatus(await request(path, { token: owner.token }), 200,
      'Database row survives unauthorized writes'), [published]);

    assert.deepEqual(expectStatus(await request(path, {
      token: owner.token, method: 'DELETE',
    }), 200, 'Owner can delete the published listing'), [published]);
    assert.deepEqual(expectStatus(await request(path), 200, 'Deleted row disappears publicly'), []);
  }
});
