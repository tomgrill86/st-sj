import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupabaseMarketplace } from './supabaseMarketplace.js';

const id = 'e570f5a8-3927-404f-9b28-68671150bace';
const createMarket = () => createSupabaseMarketplace('http://127.0.0.1:54321', 'test-key', async () => null);

test('rejects status changes and deletions without a listing ID before sending a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const market = createMarket();

  for (const missingId of [undefined, null, '', '   ']) {
    await assert.rejects(market.setStatus(missingId, 'closed'), /Mangler annonse-ID/);
    await assert.rejects(market.remove(missingId), /Mangler annonse-ID/);
  }

  assert.equal(fetch.mock.callCount(), 0);
});

test('filters existing listing writes by ID and still allows listing creation', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([{ id }]));
  const market = createMarket();
  const draft = { title: 'Syntetisk annonse', price: 25, status: 'draft' };

  await market.save(id, draft);
  await market.setStatus(id, 'closed');
  await market.remove(id);
  await market.save(null, draft);

  const requests = fetch.mock.calls.map(({ arguments: [url, options] }) =>
    [options.method, new URL(url).searchParams.get('id')]);
  assert.deepEqual(requests, [
    ['PATCH', 'eq.' + id],
    ['PATCH', 'eq.' + id],
    ['DELETE', 'eq.' + id],
    ['POST', null],
  ]);
});
