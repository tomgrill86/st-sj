import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupabaseMarketplace } from './supabaseMarketplace.js';

const id = 'e570f5a8-3927-404f-9b28-68671150bace';
const createMarket = (session = null) =>
  createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', async () => session);

test('treats malformed listing IDs as unavailable before querying Supabase', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const market = createMarket();

  for (const invalidId of [undefined, '', 'ugyldig-id', id.slice(1)]) {
    assert.equal(await market.listing(invalidId), null);
  }
  assert.equal(fetch.mock.callCount(), 0);

  assert.equal((await market.listing(id)).id, id);
  const [url] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).searchParams.get('id'), 'eq.' + id);
  assert.equal(fetch.mock.calls[0].arguments[1].headers.Authorization, 'Bearer test-key');
});

test('reads owned listings only with a session for the requested account', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id, seller_id: id }]));
  const otherId = '926f697e-d2a2-49ba-860d-c9b47ba06044';

  for (const session of [null, { user: { id } }, { user: { id: otherId }, access_token: 'other-session' }]) {
    await assert.rejects(createMarket(session).owned(id), /Logg inn for å se dine annonser/);
  }
  assert.equal(fetch.mock.callCount(), 0);

  const getSession = t.mock.fn(async () => ({ user: { id }, access_token: 'owner-session' }));
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', getSession);
  assert.equal((await market.owned(id))[0].seller_id, id);
  assert.equal(getSession.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).searchParams.get('seller_id'), 'eq.' + id);
  assert.equal(options.headers.Authorization, 'Bearer owner-session');
});

test('rejects listing changes with missing or malformed IDs before sending a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const market = createMarket({ user: { id }, access_token: 'synthetic-session' });

  for (const missingId of [undefined, null, '', '   ']) {
    await assert.rejects(market.setStatus(missingId, 'closed'), /Mangler annonse-ID/);
    await assert.rejects(market.remove(missingId), /Mangler annonse-ID/);
  }

  const invalidId = 'ugyldig-id';
  const draft = { title: 'Syntetisk annonse' };
  await assert.rejects(market.save('', draft), /Mangler annonse-ID/);
  await assert.rejects(market.save(invalidId, { title: 'Syntetisk annonse' }), /Ugyldig annonse-ID/);
  await assert.rejects(market.setStatus(invalidId, 'closed'), /Ugyldig annonse-ID/);
  await assert.rejects(market.remove(invalidId), /Ugyldig annonse-ID/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('filters existing listing writes by ID and still allows listing creation', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const market = createMarket({ user: { id }, access_token: 'synthetic-session' });
  const draft = { title: 'Syntetisk annonse', price: 25, status: 'draft' };

  await market.save(id, draft);
  await market.setStatus(id, 'closed');
  await market.remove(id);
  await market.save(null, draft);

  const requests = fetch.mock.calls.map(({ arguments: [url, options] }) =>
    [options.method, new URL(url).searchParams.get('id')]);
  for (const { arguments: [, options] } of fetch.mock.calls) {
    assert.equal(options.headers.Authorization, 'Bearer synthetic-session');
  }
  assert.deepEqual(requests, [
    ['PATCH', 'eq.' + id],
    ['PATCH', 'eq.' + id],
    ['DELETE', 'eq.' + id],
    ['POST', null],
  ]);
});

test('rejects listing writes locally when the authenticated session is missing or incomplete', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const draft = { title: 'Syntetisk annonse', price: 25, status: 'draft' };

  for (const session of [null, { user: { id } }, { access_token: 'synthetic-session' }]) {
    const market = createMarket(session);
    await assert.rejects(market.save(null, draft), /Logg inn for å endre annonser/);
    await assert.rejects(market.save(id, draft), /Logg inn for å endre annonser/);
    await assert.rejects(market.setStatus(id, 'closed'), /Logg inn for å endre annonser/);
    await assert.rejects(market.remove(id), /Logg inn for å endre annonser/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('rejects a listing save after the editor account changes', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const editorId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const market = createMarket({ user: { id }, access_token: 'synthetic-session' });
  const draft = { title: 'Syntetisk annonse', price: 25, seller_id: editorId };

  await assert.rejects(market.save(null, draft), /Kontoen har endret seg/);
  await assert.rejects(market.save(id, draft), /Kontoen har endret seg/);
  assert.equal(fetch.mock.callCount(), 0);

  await market.save(null, { ...draft, seller_id: id });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(Object.hasOwn(JSON.parse(fetch.mock.calls[0].arguments[1].body), 'seller_id'), false);
});

test('stops listing status changes and deletion after an account change', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const previousAccount = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const market = createMarket({ user: { id }, access_token: 'synthetic-session' });

  await assert.rejects(market.setStatus(id, 'closed', previousAccount), /Kontoen har endret seg/);
  await assert.rejects(market.remove(id, previousAccount), /Kontoen har endret seg/);
  assert.equal(fetch.mock.callCount(), 0);

  await market.setStatus(id, 'closed', id);
  await market.remove(id, id);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [, options] }) => options.method), ['PATCH', 'DELETE']);
});

test('uses the same authenticated session for the image path and upload request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const getSession = t.mock.fn(async () => null);
  getSession.mock.mockImplementationOnce(async () => ({ user: { id }, access_token: 'synthetic-session' }));
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', getSession);
  const file = new Blob(['synthetic image'], { type: 'image/png' });

  const path = await market.uploadImage(file);

  assert.equal(getSession.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.match(path, new RegExp('^' + id + '/[0-9a-f-]{36}\\.png$'));
  assert.equal(new URL(url).pathname, '/storage/v1/object/listing-images/' + path);
  assert.equal(options.headers.Authorization, 'Bearer synthetic-session');
});

test('does not send an image upload without an authenticated session token', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', async () => ({ user: { id } }));
  const file = new Blob(['synthetic image'], { type: 'image/png' });

  await assert.rejects(market.uploadImage(file), /Logg inn for å laste opp bilder/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('rejects image uploads after the editor account changes', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const editorId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const market = createMarket({ user: { id }, access_token: 'synthetic-session' });
  const file = new Blob(['synthetic image'], { type: 'image/png' });

  await assert.rejects(market.uploadImage(file, editorId), /Kontoen har endret seg/);
  assert.equal(fetch.mock.callCount(), 0);
  await market.uploadImage(file, id);
  assert.equal(fetch.mock.callCount(), 1);
});

test('rejects unsupported image types and sizes before preparing an upload', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const getSession = t.mock.fn(async () => null);
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', getSession);
  const invalidFiles = [
    new Blob(['synthetic'], { type: 'image/gif' }),
    new Blob(['synthetic'], { type: 'constructor' }),
    new Blob([], { type: 'image/png' }),
    new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/webp' }),
  ];

  for (const file of invalidFiles) {
    await assert.rejects(market.uploadImage(file), /Velg et JPG-, PNG- eller WebP-bilde på maks 5 MB/);
  }
  assert.equal(getSession.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('stops canceled image downloads before starting a Storage request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('synthetic image'));
  const getSession = t.mock.fn(async () => null);
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', getSession);
  const path = id + '/synthetic.png';

  await assert.rejects(market.downloadImage(path, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(getSession.mock.callCount(), 0);

  const pendingSession = Promise.withResolvers();
  getSession.mock.mockImplementation(() => pendingSession.promise);
  const controller = new AbortController();
  const download = market.downloadImage(path, controller.signal);
  assert.equal(getSession.mock.callCount(), 1);
  controller.abort();
  pendingSession.resolve(null);
  await assert.rejects(download, { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('favorites require the current account and valid listing IDs before making requests', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const otherId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const market = createMarket({ user: { id }, access_token: 'owner-session' });

  await assert.rejects(createMarket().favorites(id), /Logg inn/);
  await assert.rejects(createMarket().addFavorite(id, otherId), /Logg inn/);
  await assert.rejects(createMarket().removeFavorite(id, otherId), /Logg inn/);
  await assert.rejects(market.favorites(otherId), /Kontoen har endret seg/);
  await assert.rejects(market.addFavorite(otherId, id), /Kontoen har endret seg/);
  await assert.rejects(market.removeFavorite(otherId, id), /Kontoen har endret seg/);
  await assert.rejects(market.addFavorite(id, ''), /Ugyldig annonse-ID/);
  await assert.rejects(market.removeFavorite(id, undefined), /Ugyldig annonse-ID/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('favorites use the owner token and only send the listing ID on creation', async (t) => {
  const listingId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const rows = [{ listing_id: listingId, created_at: '2026-12-14T00:00:00Z' }];
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(rows));
  const market = createMarket({ user: { id }, access_token: 'owner-session' });

  assert.deepEqual(await market.favorites(id), rows);
  await market.addFavorite(id, listingId);
  await market.removeFavorite(id, listingId);

  const [read, add, remove] = fetch.mock.calls.map(({ arguments: [url, options] }) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.pathname, '/rest/v1/favorites');
    assert.equal(options.headers.Authorization, 'Bearer owner-session');
    return { params: endpoint.searchParams, options };
  });
  assert.equal(read.options.method, 'GET');
  assert.equal(read.params.get('user_id'), 'eq.' + id);
  assert.equal(add.options.method, 'POST');
  assert.deepEqual(JSON.parse(add.options.body), { listing_id: listingId });
  assert.equal(add.params.get('on_conflict'), 'user_id,listing_id');
  assert.equal(remove.options.method, 'DELETE');
  assert.equal(remove.params.get('user_id'), 'eq.' + id);
  assert.equal(remove.params.get('listing_id'), 'eq.' + listingId);
});

test('message transport sends only envelope fields and pins each request to the active account', async (t) => {
  const conversationId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  const envelope = {
    message_id: id, conversation_id: conversationId, sender_id: id, sequence_number: 1,
    version: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', ratchet_header: '',
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([envelope]));
  let session = { user: { id }, access_token: 'original-session' };
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', async () => session);

  assert.equal((await market.storeMessageEnvelope(id, { ...envelope, plaintext: 'synthetic' })).sender_id, id);
  assert.deepEqual(await market.messageEnvelopes(id, conversationId), [envelope]);
  const [[writeUrl, write], [readUrl, read]] = fetch.mock.calls.map((call) => call.arguments);
  assert.equal(new URL(writeUrl).pathname, '/rest/v1/messages');
  assert.equal(write.method, 'POST');
  assert.equal(write.headers.Authorization, 'Bearer original-session');
  const { sender_id, ...expected } = envelope;
  assert.deepEqual(JSON.parse(write.body), expected);
  assert.equal(new URL(readUrl).searchParams.get('conversation_id'), 'eq.' + conversationId);
  assert.equal(read.headers.Authorization, 'Bearer original-session');

  session = { user: { id: conversationId }, access_token: 'other-session' };
  await assert.rejects(market.messageEnvelopes(id, conversationId), /Kontoen har endret seg/);
  await assert.rejects(market.storeMessageEnvelope(id, envelope), /Kontoen har endret seg/);
  await assert.rejects(market.storeMessageEnvelope(conversationId, envelope), /annen avsender/);
  session = null;
  await assert.rejects(market.messageEnvelopes(id, conversationId), /Logg inn/);
  await assert.rejects(market.storeMessageEnvelope(id, envelope), /Logg inn/);
  assert.equal(fetch.mock.callCount(), 2);
});

test('conversation adapter does not use another account after a duplicate start', async (t) => {
  const sellerId = '926f697e-d2a2-49ba-860d-c9b47ba06044';
  let session = { user: { id }, access_token: 'buyer-session' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    session = { user: { id: sellerId }, access_token: 'seller-session' };
    return Response.json([]);
  });
  const market = createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', async () => session);

  await assert.rejects(market.startConversation(id, id, id), /Ugyldig mottaker/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(market.startConversation(id, id, sellerId), /Kontoen har endret seg/);
  await assert.rejects(market.conversations(id), /Kontoen har endret seg/);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/rest/v1/conversations');
  assert.equal(options.headers.Authorization, 'Bearer buyer-session');
  assert.deepEqual(JSON.parse(options.body), { listing_id: id, seller_id: sellerId });
});
