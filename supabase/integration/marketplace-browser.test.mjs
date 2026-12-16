import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { chromium } from 'playwright';

const app = 'http://127.0.0.1:5173';
const api = 'http://127.0.0.1:54321';
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC', 'base64');

async function admin(path, method, body) {
  const response = await fetch(api + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { apikey: serviceRole, Authorization: 'Bearer ' + serviceRole, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(response.ok, method + ' synthetic fixture failed: ' + response.status);
  return response.json();
}

async function awaitApp() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(app, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok && (await response.text()).includes('/src/main.jsx')) return;
    await wait(500);
  }
  assert.fail('The ordinary STÆSJ app did not start');
}

async function login(page, user) {
  await page.goto(app + '/login');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  try {
    await page.getByRole('button', { name: 'Logg ut', exact: true }).waitFor({ timeout: 10000 });
  } catch (error) {
    console.error('Login page:', new URL(page.url()).pathname, (await page.locator('body').innerText()).slice(0, 180));
    throw error;
  }
}

async function prepareEncryptedParticipant(page, userId) {
  return page.evaluateHandle(async ({ api, anonKey, userId }) => {
    const { createSupabaseMarketplace } = await import('/src/lib/supabaseMarketplace.js');
    const e2ee = await import('/src/lib/e2ee/index.js');
    const identity = e2ee.generateIdentityKeyPair();
    const market = createSupabaseMarketplace(api, anonKey, async () => {
      return JSON.parse(localStorage.getItem('staesj-auth:' + api));
    });

    async function conversationKey(conversationId, peerId, peerPublicKey) {
      const state = await e2ee.createSessionState({
        mySecretKey: identity.secretKey, myPublicKey: identity.publicKey,
        theirPublicKey: e2ee.publicKeyFromBase64(peerPublicKey),
        conversationId, myUserId: userId, theirUserId: peerId,
      });
      return e2ee.deriveMessageKey(state);
    }

    return {
      publicKey: e2ee.publicKeyToBase64(identity.publicKey),
      async conversationForListing(listingId) {
        const conversations = await market.conversations(userId);
        return conversations.find((conversation) => conversation.listing_id === listingId)?.id;
      },
      async send({ conversationId, peerId, peerPublicKey, plaintext }) {
        const key = await conversationKey(conversationId, peerId, peerPublicKey);
        const envelope = await e2ee.sealMessage({
          conversation_id: conversationId, sender_id: userId, sequence_number: 1, plaintext, key,
        });
        const stored = await market.storeMessageEnvelope(userId, envelope);
        return stored.message_id;
      },
      async receive({ conversationId, peerId, peerPublicKey, messageId }) {
        const key = await conversationKey(conversationId, peerId, peerPublicKey);
        const envelopes = await market.messageEnvelopes(userId, conversationId);
        const envelope = envelopes.find((message) => message.message_id === messageId);
        const opened = await e2ee.openMessage({ envelope, expectedConversationId: conversationId, expectedSenderId: peerId, key });
        return opened.plaintext;
      },
    };
  }, { api, anonKey, userId });
}

test('ordinary STÆSJ app publishes, edits, unpublishes and deletes a listing with a private Storage image', {
  timeout: 120000,
}, async (t) => {
  assert.ok(anonKey && serviceRole, 'Set the disposable local Supabase keys');
  await awaitApp();
  const users = [];
  const imagePaths = new Set();
  const avatarPaths = new Set();
  let category;
  const outside = new Set();
  const browserErrors = [];
  const pages = new Map();
  const artifactDir = process.env.STAESJ_BROWSER_ARTIFACT_DIR;
  const executablePath = process.env.STAESJ_CHROMIUM_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});

  async function createUser() {
    const email = 'ui-' + randomUUID() + '@staesj.invalid';
    const password = 'Local-' + randomUUID();
    const user = await admin('/auth/v1/admin/users', 'POST', { email, password, email_confirm: true });
    users.push(user.id);
    return { ...user, password };
  }

  async function newPage(role) {
    const context = await browser.newContext();
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if ((url.origin === app && !url.pathname.startsWith('/api/')) || url.origin === api) return route.continue();
      // The existing app stylesheet requests fonts that are unnecessary for this test.
      if (url.origin !== 'https://fonts.googleapis.com') outside.add(url.origin + url.pathname);
      return route.abort();
    });
    const page = await context.newPage();
    pages.set(role, page);
    page.on('pageerror', (error) => browserErrors.push(error.message));
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      const prefix = '/storage/v1/object/listing-images/';
      if (response.request().method() === 'POST' && response.ok() && path.startsWith(prefix)) {
        imagePaths.add(decodeURIComponent(path.slice(prefix.length)));
      }
      const avatarPrefix = '/storage/v1/object/seller-avatars/';
      if (response.request().method() === 'POST' && response.ok() && path.startsWith(avatarPrefix)) {
        avatarPaths.add(decodeURIComponent(path.slice(avatarPrefix.length)));
      }
    });
    return page;
  }

  try {
    // Load E2EE dependencies before opening pages that connect to Vite's reload socket.
    const warmupPage = await browser.newPage();
    try {
      const warmupUrl = app + '/e2ee-test-warmup';
      await warmupPage.route(warmupUrl, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
      await warmupPage.goto(warmupUrl);
      await warmupPage.evaluate(async () => { await import('/src/lib/e2ee/index.js'); });
    } finally {
      await warmupPage.close();
    }
    const [a, b] = await Promise.all([createUser(), createUser()]);
    [category] = await admin('/rest/v1/categories', 'POST', {
      name: 'Syntetisk utstyr', slug: 'test-' + randomUUID(),
    });
    const owner = await newPage('owner');
    const other = await newPage('other');
    const visitor = await newPage('visitor');
    await login(owner, a);

    const privateName = 'Privat syntetisk navn';
    const publicName = 'Offentlig syntetisk selger';
    await owner.goto(app + '/profile');
    const privateNameInput = owner.locator('#private-name:enabled');
    await privateNameInput.fill(privateName);
    await owner.getByRole('button', { name: 'Lagre privat navn' }).click();
    await owner.getByRole('status').filter({ hasText: 'Privat profilnavn er lagret.' }).waitFor();
    await visitor.goto(app + '/seller/' + a.id);
    await visitor.getByRole('heading', { name: 'Selgerprofilen er ikke tilgjengelig' }).waitFor();
    assert.equal(await visitor.getByText(privateName, { exact: true }).count(), 0);
    await owner.goto(app + '/profile');
    const sellerName = owner.getByLabel('Offentlig selgernavn', { exact: true });
    await sellerName.fill(publicName);
    await owner.getByRole('button', { name: 'Lagre offentlig navn' }).click();
    await owner.getByRole('status').filter({ hasText: 'Offentlig selgernavn er lagret.' }).waitFor();
    await visitor.reload();
    await visitor.getByRole('heading', { name: publicName, exact: true }).waitFor();
    assert.equal(await visitor.getByText(privateName, { exact: true }).count(), 0);
    await owner.reload();
    await privateNameInput.waitFor();
    assert.equal(await privateNameInput.inputValue(), privateName);
    const updatedPrivateName = privateName + ' oppdatert';
    await privateNameInput.fill(updatedPrivateName);
    await owner.getByRole('button', { name: 'Lagre privat navn' }).click();
    await owner.getByRole('status').filter({ hasText: 'Privat profilnavn er lagret.' }).waitFor();
    await visitor.reload();
    await visitor.getByRole('heading', { name: publicName, exact: true }).waitFor();
    assert.equal(await visitor.getByText(updatedPrivateName, { exact: true }).count(), 0);
    const updatedPublicName = publicName + ' oppdatert';
    await owner.reload();
    await privateNameInput.waitFor();
    assert.equal(await privateNameInput.inputValue(), updatedPrivateName);
    await sellerName.fill(updatedPublicName);
    await owner.getByRole('button', { name: 'Lagre offentlig navn' }).click();
    await owner.getByRole('status').filter({ hasText: 'Offentlig selgernavn er lagret.' }).waitFor();
    await visitor.reload();
    await visitor.getByRole('heading', { name: updatedPublicName, exact: true }).waitFor();
    const publicAvatar = visitor.getByRole('img', { name: 'Selgeravatar', exact: true });
    assert.equal(await publicAvatar.count(), 0);

    await owner.getByLabel('Offentlig selgeravatar').setInputFiles({
      name: 'syntetisk-avatar.png', mimeType: 'image/png', buffer: png,
    });
    await owner.getByRole('button', { name: 'Publiser avatar' }).click();
    await owner.getByRole('status').filter({ hasText: 'Avataren er publisert.' }).waitFor();
    assert.equal(avatarPaths.size, 1);
    const [avatarPath] = avatarPaths;
    const readAvatar = () => fetch(api + '/storage/v1/object/authenticated/seller-avatars/' + avatarPath, {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal((await readAvatar()).status, 200);
    await visitor.reload();
    await visitor.waitForFunction(() => document.querySelector('img[alt="Selgeravatar"]')?.naturalWidth > 0);
    await owner.reload();
    await owner.getByRole('button', { name: 'Fjern offentlig avatar' }).click();
    await owner.getByRole('status').filter({ hasText: 'Avataren er fjernet fra profilen.' }).waitFor();
    assert.ok([400, 401, 403, 404].includes((await readAvatar()).status));
    await visitor.reload();
    await visitor.getByRole('heading', { name: updatedPublicName, exact: true }).waitFor();
    assert.equal(await publicAvatar.count(), 0);

    await owner.emulateMedia({ colorScheme: 'light' });
    await owner.goto(app + '/profile');
    await owner.getByRole('button', { name: 'Bytt til Natt' }).click();
    await owner.reload();
    await owner.getByLabel('Natt – mørk modus').waitFor();
    await owner.locator('html.dark').waitFor();
    assert.ok(await owner.getByLabel('Natt – mørk modus').isChecked());
    await owner.setViewportSize({ width: 360, height: 800 });
    await owner.getByLabel('Følg enheten').check();
    await owner.locator('html.light').waitFor();
    await owner.emulateMedia({ colorScheme: 'dark' });
    await owner.locator('html.dark').waitFor();
    await owner.getByRole('button', { name: 'Bytt til Fjord' }).click();
    await owner.locator('html.light').waitFor();
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await owner.setViewportSize({ width: 1280, height: 720 });

    await owner.goto(app + '/sell?edit=');
    await owner.getByRole('alert').filter({ hasText: 'Mangler annonse-ID.' }).waitFor();
    assert.equal(await owner.getByPlaceholder('Hva selger du?').count(), 0);

    const title = 'Syntetisk STÆSJ ' + randomUUID();
    const editedTitle = title + ' redigert';
    const categoryRequests = (url) => url.origin === api && url.pathname === '/rest/v1/categories';
    const temporarilyUnavailable = (route) => route.fulfill({
      status: 503,
      headers: { 'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Headers': '*' },
    });
    await owner.route(categoryRequests, temporarilyUnavailable);
    await owner.goto(app + '/sell');
    const titleInput = owner.getByPlaceholder('Hva selger du?');
    const priceInput = owner.getByPlaceholder('0,00');
    await titleInput.fill(title);
    await priceInput.fill('125.50');
    await owner.getByRole('alert').filter({ hasText: 'Kunne ikke hente kategoriene.' }).waitFor();
    assert.ok(await owner.getByLabel('Kategori', { exact: true }).isDisabled());
    await owner.unroute(categoryRequests);
    await owner.getByRole('button', { name: 'Prøv kategorier igjen' }).click();
    await owner.getByLabel('Kategori', { exact: true }).selectOption(category.id);
    assert.equal(await titleInput.inputValue(), title);

    const saveDraft = owner.getByRole('button', { name: 'Lagre utkast' });
    await titleInput.fill('📦📦');
    await saveDraft.click();
    await owner.getByRole('alert').filter({ hasText: 'Tittelen må være minst 3 tegn.' }).waitFor();
    await titleInput.fill('A'.repeat(141));
    await saveDraft.click();
    await owner.getByRole('alert').filter({ hasText: 'Tittelen kan ha maks 140 tegn.' }).waitFor();
    await titleInput.fill(title);
    await priceInput.fill('125.501');
    await saveDraft.click();
    await owner.getByRole('alert').filter({ hasText: 'Prisen kan ha maks to desimaler.' }).waitFor();
    assert.equal(await priceInput.inputValue(), '125.501');
    await priceInput.fill('125.50');

    const imageInput = owner.locator('input[type=file]');
    const images = Array.from({ length: 9 }, (_, index) =>
      ({ name: `syntetisk-${index + 1}.png`, mimeType: 'image/png', buffer: png }));
    const uploads = (url) => url.origin === api && url.pathname.startsWith('/storage/v1/object/listing-images/');
    const uploadedImages = owner.getByRole('button', { name: 'Remove image', exact: true });
    await owner.route(uploads, temporarilyUnavailable);
    await imageInput.setInputFiles(images[0]);
    const uploadError = owner.getByRole('alert').filter({ hasText: 'Forespørselen kunne ikke fullføres (503).' });
    await uploadError.waitFor();
    assert.equal(await imageInput.inputValue(), '', 'The same file can be selected again');
    assert.ok(await owner.getByRole('button', { name: 'Add image' }).isEnabled());
    assert.equal(await uploadedImages.count(), 0);
    assert.equal(imagePaths.size, 0);
    assert.equal(await titleInput.inputValue(), title);
    await owner.unroute(uploads);

    await imageInput.setInputFiles([
      { name: 'tomt.png', mimeType: 'image/png', buffer: Buffer.alloc(0) },
      ...images,
    ]);
    await owner.getByRole('alert')
      .filter({ hasText: 'Velg et JPG-, PNG- eller WebP-bilde på maks 5 MB.' })
      .filter({ hasText: 'Du kan ha maks 8 bilder per annonse. Resten av filene ble ikke lastet opp.' })
      .waitFor();
    assert.equal(await uploadError.count(), 0);
    assert.equal(await uploadedImages.count(), 8);
    assert.equal(imagePaths.size, 8);
    for (let index = 7; index >= 3; index--) await uploadedImages.nth(index).click();
    await owner.waitForFunction(() => document.querySelector('img[alt="Image 3"]')?.naturalWidth > 0);
    const [imagePath, secondImagePath, coverImagePath] = imagePaths;
    const expectedImages = [coverImagePath, imagePath, secondImagePath];
    const desktopViewport = owner.viewportSize();
    await owner.setViewportSize({ width: 390, height: 844 });
    const makeCover = owner.getByRole('button', { name: 'Make cover', exact: true }).last();
    assert.equal(await makeCover.evaluate((button) => getComputedStyle(button).opacity), '1');
    await makeCover.click();
    await owner.setViewportSize(desktopViewport);
    const readImage = (path = imagePath) => fetch(
      api + '/storage/v1/object/authenticated/listing-images/' + path,
      { headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey } },
    );

    const { promise: allowDraftSave, resolve: releaseDraftSave } = Promise.withResolvers();
    const listingRequests = (url) => url.origin === api && url.pathname === '/rest/v1/listings';
    await owner.route(listingRequests, async (route) => {
      if (route.request().method() === 'POST') await allowDraftSave;
      await route.continue();
    });
    try {
      const draftRequest = owner.waitForRequest((request) =>
        listingRequests(new URL(request.url())) && request.method() === 'POST');
      await owner.getByRole('button', { name: 'Lagre utkast' }).click();
      const draft = (await draftRequest).postDataJSON();
      assert.deepEqual(draft.image_paths, expectedImages);
      assert.equal(draft.price_minor, 12550);
      assert.ok(await owner.getByRole('button', { name: 'Add image' }).isDisabled());
      assert.ok(await owner.getByRole('button', { name: 'Remove image' }).first().isDisabled());
      assert.ok(await owner.locator('input[type=file]').isDisabled());
    } finally {
      releaseDraftSave();
    }
    await owner.getByRole('heading', { name: title, exact: true }).waitFor();
    await owner.unroute(listingRequests);
    const detail = await owner.getByRole('link', { name: new RegExp(title) }).getAttribute('href');
    assert.ok(detail?.startsWith('/listing/'));
    const id = detail.slice('/listing/'.length);

    await owner.route(listingRequests, temporarilyUnavailable);
    await owner.reload();
    await owner.getByRole('alert').filter({ hasText: 'Kunne ikke hente annonsene dine.' }).waitFor();
    assert.equal(await owner.getByText("You haven't listed anything yet").count(), 0);
    await owner.unroute(listingRequests);
    await owner.getByRole('button', { name: 'Prøv igjen' }).click();
    await owner.getByRole('heading', { name: title, exact: true }).waitFor();

    await owner.route(listingRequests, temporarilyUnavailable);
    await owner.evaluate(async () => {
      const { queryClientInstance } = await import('/src/lib/query-client.js');
      await queryClientInstance.invalidateQueries({ queryKey: ['my-listings'] });
    });
    const refreshError = owner.getByRole('alert').filter({ hasText: 'Viser sist hentede annonser.' });
    await refreshError.waitFor();
    assert.ok(await owner.getByRole('heading', { name: title, exact: true }).isVisible());
    await owner.unroute(listingRequests);
    await owner.getByRole('button', { name: 'Prøv igjen' }).click();
    await refreshError.waitFor({ state: 'hidden' });
    assert.ok(await owner.getByRole('heading', { name: title, exact: true }).isVisible());

    await visitor.goto(app + '/listing/ugyldig-id');
    await visitor.getByRole('heading', { name: 'Listing not available' }).waitFor();
    await visitor.goto(app + detail);
    await visitor.getByRole('heading', { name: 'Listing not available' }).waitFor();
    assert.ok([400, 401, 403, 404].includes((await readImage()).status), 'Draft image denied to anonymous');
    await visitor.goto(app + '/browse?q=' + encodeURIComponent(title));
    await visitor.getByText('No listings match your search').waitFor();

    await login(other, b);
    await other.goto(app + detail);
    await other.getByRole('heading', { name: 'Listing not available' }).waitFor();
    await other.goto(app + '/browse?q=' + encodeURIComponent(title));
    await other.getByText('No listings match your search').waitFor();

    await owner.getByRole('button', { name: 'Actions' }).click();
    await owner.getByRole('button', { name: 'Publiser', exact: true }).click();
    await owner.getByRole('alert').filter({ hasText: 'Legg til en beskrivelse før du publiserer.' }).waitFor();
    await owner.getByRole('heading', { name: 'Drafts (1)', exact: true }).waitFor();
    await owner.getByRole('link', { name: 'Edit', exact: true }).click();
    await owner.waitForFunction((title) => document.querySelector('input[placeholder="Hva selger du?"]')?.value === title, title);
    await owner.getByPlaceholder('Beskriv hva du tilbyr, tilstand, detaljer…').fill('Lokal testannonse med syntetiske bilder.');
    await owner.getByRole('button', { name: 'Lagre utkast' }).click();
    await owner.getByRole('heading', { name: title, exact: true }).waitFor();

    await owner.getByRole('button', { name: 'Actions' }).click();
    await owner.getByRole('button', { name: 'Publiser', exact: true }).click();
    await owner.getByText('Aktiv', { exact: true }).waitFor();

    await visitor.goto(app + detail);
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(await visitor.getByRole('button', { name: 'Lagre som favoritt' }).count(), 0);
    assert.equal(await visitor.getByRole('button', { name: 'Start samtale' }).count(), 0);
    const sellerLink = visitor.getByRole('link', { name: 'Selgerprofil ' + updatedPublicName, exact: true });
    await sellerLink.click();
    await visitor.waitForURL(app + '/seller/' + a.id);
    await visitor.getByRole('heading', { name: updatedPublicName, exact: true }).waitFor();
    assert.equal(await visitor.getByText(updatedPrivateName, { exact: true }).count(), 0);

    await visitor.goto(app + '/messages');
    await visitor.waitForURL((url) => url.pathname === '/login' && url.searchParams.get('returnTo') === '/messages');
    await other.getByRole('banner').getByRole('link', { name: 'Meldinger', exact: true }).click();
    await other.getByText('Ingen samtaler ennå.', { exact: true }).waitFor();

    await other.goto(app + detail);
    const startConversation = other.getByRole('button', { name: 'Start samtale', exact: true });
    const conversationListing = other.getByRole('link', { name: title, exact: true });
    await startConversation.click();
    await other.waitForURL(app + '/messages');
    await other.getByRole('heading', { name: 'Samtaler', exact: true }).waitFor();
    await conversationListing.waitFor();
    assert.equal(await conversationListing.getAttribute('href'), detail);
    await conversationListing.click();
    await startConversation.click();
    await other.waitForURL(app + '/messages');
    await conversationListing.waitFor();
    assert.equal(await conversationListing.count(), 1, 'Starting again reuses the same conversation');

    await t.test('two Chromium contexts encrypt and decrypt a Supabase message with temporary keys', async () => {
      const buyer = await prepareEncryptedParticipant(other, b.id);
      const seller = await prepareEncryptedParticipant(owner, a.id);
      try {
        const conversationId = await buyer.evaluate((participant, listingId) => participant.conversationForListing(listingId), id);
        assert.ok(conversationId);
        const [buyerPublicKey, sellerPublicKey] = await Promise.all([
          buyer.evaluate((participant) => participant.publicKey),
          seller.evaluate((participant) => participant.publicKey),
        ]);
        const plaintext = 'Syntetisk Chromium-melding';
        const messageId = await buyer.evaluate((participant, input) => participant.send(input), {
          conversationId, peerId: a.id, peerPublicKey: sellerPublicKey, plaintext,
        });
        const received = await seller.evaluate((participant, input) => participant.receive(input), {
          conversationId, peerId: b.id, peerPublicKey: buyerPublicKey, messageId,
        });
        assert.equal(received, plaintext);
      } finally {
        await Promise.all([buyer.dispose(), seller.dispose()]);
      }
    });

    const outsider = await createUser();
    const switchTab = await other.context().newPage();
    try {
      await login(switchTab, outsider);
      await other.getByRole('alert').filter({ hasText: 'Kontoen har endret seg.' }).waitFor();
      assert.equal(await conversationListing.count(), 0, 'The original tab hides the previous account inbox');
      await other.getByRole('button', { name: 'Last inn på nytt' }).click();
      await other.getByText('Ingen samtaler ennå.', { exact: true }).waitFor();
    } finally {
      await switchTab.close();
    }
    await login(other, b);
    await other.waitForURL(app + '/');

    await visitor.goto(app + '/favorites');
    await visitor.waitForURL((url) => url.pathname === '/login' && url.searchParams.get('returnTo') === '/favorites');

    const favoritesLink = other.getByRole('banner').getByRole('link', { name: 'Favoritter', exact: true });
    const emptyFavorites = other.getByText('Ingen favoritter ennå', { exact: true });
    const savedListing = other.getByRole('link', { name: title, exact: true });
    const saveFavorite = other.getByRole('button', { name: 'Lagre som favoritt', exact: true });
    const removeFavorite = other.getByRole('button', { name: 'Fjern fra favoritter', exact: true });
    await other.goto(app + detail);
    await saveFavorite.click();
    await removeFavorite.waitFor();
    await favoritesLink.click();
    await savedListing.waitFor();
    assert.equal(await savedListing.getAttribute('href'), detail);

    // Sign in to both accounts in the same browser context and revisit the listing.
    await other.getByRole('button', { name: 'Logg ut', exact: true }).click();
    await other.waitForURL(app + '/');
    await other.getByRole('link', { name: 'Logg inn', exact: true }).first().waitFor();
    await login(other, a);
    await other.waitForURL(app + '/');
    await other.goto(app + detail);
    await saveFavorite.and(other.locator(':enabled')).waitFor();
    assert.equal(await removeFavorite.count(), 0);
    await favoritesLink.click();
    await emptyFavorites.waitFor();
    assert.equal(await savedListing.count(), 0);
    await other.getByRole('button', { name: 'Logg ut', exact: true }).click();
    await other.waitForURL(app + '/');
    await other.getByRole('link', { name: 'Logg inn', exact: true }).first().waitFor();
    await login(other, b);
    await other.waitForURL(app + '/');
    await favoritesLink.click();
    await savedListing.waitFor();
    await other.getByRole('button', { name: 'Fjern ' + title + ' fra favoritter', exact: true }).click();
    await emptyFavorites.waitFor();
    await other.goto(app + detail);
    await saveFavorite.and(other.locator(':enabled')).waitFor();

    await visitor.route(listingRequests, temporarilyUnavailable);
    await visitor.goto(app + '/');
    await visitor.getByRole('alert').filter({ hasText: 'Kunne ikke hente annonsene på forsiden.' }).waitFor();
    assert.equal(await visitor.getByText('Ingen annonser ennå', { exact: true }).count(), 0);
    await visitor.unroute(listingRequests);
    await visitor.getByRole('button', { name: 'Prøv igjen' }).click();
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();

    await visitor.route(listingRequests, temporarilyUnavailable);
    await visitor.goto(app + '/browse?q=' + encodeURIComponent(title));
    await visitor.getByRole('alert').filter({ hasText: 'Kunne ikke hente annonsene.' }).waitFor();
    assert.equal(await visitor.getByText('No listings match your search').count(), 0);
    await visitor.unroute(listingRequests);
    await visitor.getByRole('button', { name: 'Prøv igjen' }).click();
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(new URL(visitor.url()).searchParams.get('q'), title);

    const search = visitor.getByPlaceholder('Finn stæsj...', { exact: true }).first();
    const unmatchedQuery = title + ' uten treff';
    await search.fill(unmatchedQuery);
    await search.press('Enter');
    await visitor.getByText('No listings match your search').waitFor();
    assert.equal(new URL(visitor.url()).searchParams.get('q'), unmatchedQuery);
    await visitor.goBack();
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(new URL(visitor.url()).searchParams.get('q'), title);

    await visitor.route(listingRequests, temporarilyUnavailable);
    await visitor.getByRole('link', { name: new RegExp(title) }).click();
    await visitor.getByRole('alert').filter({ hasText: 'Kunne ikke hente annonsedetaljene.' }).waitFor();
    assert.equal(await visitor.getByRole('heading', { name: 'Listing not available' }).count(), 0);
    await visitor.unroute(listingRequests);
    const coverDownload = (url) => url.origin === api &&
      url.pathname === '/storage/v1/object/authenticated/listing-images/' + coverImagePath;
    await visitor.route(coverDownload, temporarilyUnavailable);
    const pendingListingResponse = visitor.waitForResponse((response) =>
      listingRequests(new URL(response.url())) && response.request().method() === 'GET' && response.ok());
    await visitor.getByRole('button', { name: 'Prøv igjen' }).click();
    const listingResponse = await pendingListingResponse;
    const [publishedListing] = await listingResponse.json();
    assert.deepEqual(publishedListing.image_paths, expectedImages);
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(new URL(visitor.url()).pathname, detail);
    await visitor.getByRole('link', { name: category.name }).waitFor();
    const imageError = visitor.getByRole('alert').filter({ hasText: 'Kunne ikke laste bildet.' });
    await imageError.waitFor();
    await visitor.unroute(coverDownload);
    await visitor.getByRole('button', { name: 'Prøv bildet igjen' }).click();
    await visitor.waitForFunction((alt) => Array.from(document.images).some((img) =>
      img.alt === alt && img.naturalWidth > 0), title);
    assert.equal(await imageError.count(), 0);

    const mainImage = visitor.getByRole('img', { name: title, exact: true });
    const firstImageUrl = await mainImage.getAttribute('src');
    await visitor.getByRole('button', { name: 'Thumbnail 2', exact: true }).click();
    await visitor.waitForFunction(({ alt, firstImageUrl }) => Array.from(document.images).some((img) =>
      img.alt === alt && img.naturalWidth > 0 && img.getAttribute('src') !== firstImageUrl), { alt: title, firstImageUrl });
    const selectedImageUrl = await mainImage.getAttribute('src');
    const listingRecord = '/rest/v1/listings?id=eq.' + id;
    try {
      await admin(listingRecord, 'PATCH', { image_paths: [imagePath, coverImagePath, secondImagePath] });
      await visitor.evaluate(async (listingId) => {
        const { queryClientInstance } = await import('/src/lib/query-client.js');
        await queryClientInstance.invalidateQueries({ queryKey: ['listing', listingId] });
      }, id);
      await visitor.getByRole('button', { name: 'Thumbnail 1', exact: true, pressed: true }).waitFor();
      assert.equal(await mainImage.getAttribute('src'), selectedImageUrl, 'Reordering keeps the selected image visible');
    } finally {
      await admin(listingRecord, 'PATCH', { image_paths: expectedImages });
    }
    assert.ok((await readImage(secondImagePath)).ok, 'Attached image is publicly readable before editing');
    const signed = await fetch(api + '/storage/v1/object/sign/listing-images/' + imagePath, {
      method: 'POST', headers: {
        apikey: anonKey, Authorization: 'Bearer ' + anonKey, 'Content-Type': 'application/json',
      }, body: JSON.stringify({ expiresIn: 60 }),
    });
    assert.ok([400, 401, 403, 404].includes(signed.status), 'Visitor cannot mint a signed URL');

    await visitor.route(categoryRequests, temporarilyUnavailable);
    await visitor.goto(app + '/browse?category=' + encodeURIComponent(category.slug + '-other'));
    await visitor.getByText('No listings match your search').waitFor();
    await visitor.goto(app + '/browse?category=' + encodeURIComponent(category.slug));
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
    const categoryError = visitor.getByRole('alert').filter({ hasText: 'Kunne ikke hente kategoriene.' });
    await categoryError.waitFor();
    const browseCategory = visitor.getByLabel('Category', { exact: true });
    assert.equal(await browseCategory.inputValue(), category.slug);
    await visitor.unroute(categoryRequests);
    const categoryResponse = visitor.waitForResponse((response) =>
      categoryRequests(new URL(response.url())) && response.ok());
    await visitor.getByRole('button', { name: 'Prøv kategorier igjen' }).click();
    await categoryResponse;
    await categoryError.waitFor({ state: 'hidden' });
    assert.equal(await browseCategory.inputValue(), category.slug);
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();

    const listingSearch = app + '/browse?q=' + encodeURIComponent(title);
    const pricedListingId = randomUUID();
    const pricedTitle = title + ' med pris';
    try {
      await admin(listingRecord, 'PATCH', { price_minor: null });
      await visitor.goto(listingSearch);
      await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
      await visitor.getByPlaceholder('Max', { exact: true }).fill('200');
      await visitor.getByText('No listings match your search').waitFor();

      await admin('/rest/v1/listings', 'POST', {
        id: pricedListingId, seller_id: a.id, title: pricedTitle, price_minor: 5000, status: 'published',
      });
      for (const sort of ['price_asc', 'price_desc']) {
        await visitor.goto(listingSearch + '&sort=' + sort);
        await visitor.getByRole('heading', { name: pricedTitle, exact: true }).waitFor();
        await visitor.getByRole('heading', { name: title, exact: true }).waitFor();
        assert.deepEqual(await visitor.getByRole('heading', { name: new RegExp('^' + title) }).allTextContents(),
          [pricedTitle, title], 'An unpriced listing comes after a priced one for ' + sort);
      }
    } finally {
      await admin(listingRecord, 'PATCH', { price_minor: publishedListing.price_minor });
      await admin('/rest/v1/listings?id=eq.' + pricedListingId, 'DELETE');
    }
    await visitor.goto(listingSearch + '&maxPrice=200');
    await visitor.getByRole('heading', { name: title, exact: true }).waitFor();

    await other.goto(app + detail);
    await other.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(await other.getByRole('link', { name: 'Edit listing' }).count(), 0);
    await other.goto(app + '/sell?edit=' + id);
    await other.getByRole('heading', { name: 'Du har ikke tilgang til å redigere annonsen' }).waitFor();
    assert.equal(await other.getByRole('button', { name: 'Slett', exact: true }).count(), 0);

    const rejected = await other.evaluate(async ({ api, anonKey, id, imagePath }) => {
      const session = JSON.parse(localStorage.getItem('staesj-auth:' + api));
      const headers = {
        apikey: anonKey, Authorization: 'Bearer ' + session.access_token,
        Prefer: 'return=representation', 'Content-Type': 'application/json',
      };
      const url = api + '/rest/v1/listings?id=eq.' + id;
      const results = [];
      for (const method of ['PATCH', 'DELETE']) {
        const response = await fetch(url, {
          method, headers, body: method === 'PATCH' ? JSON.stringify({ title: 'Uautorisert endring' }) : undefined,
        });
        results.push({ status: response.status, rows: await response.json() });
      }
      const foreignImage = await fetch(api + '/rest/v1/listings', {
        method: 'POST', headers,
        body: JSON.stringify({ title: 'Syntetisk annonse med fremmed bilde', image_paths: [imagePath] }),
      });
      return { results, foreignImage: { status: foreignImage.status, code: (await foreignImage.json()).code } };
    }, { api, anonKey, id, imagePath });
    assert.deepEqual(rejected.results, [{ status: 200, rows: [] }, { status: 200, rows: [] }]);
    assert.deepEqual(rejected.foreignImage, { status: 400, code: '23514' });

    await owner.goto(app + detail);
    await owner.getByRole('heading', { name: title, exact: true }).waitFor();
    await owner.getByRole('link', { name: 'Edit listing' }).click();
    await owner.waitForURL(app + '/sell?edit=' + id);
    await owner.route(listingRequests, temporarilyUnavailable);
    await owner.reload();
    await owner.getByRole('alert').filter({ hasText: 'Kunne ikke hente annonsen for redigering.' }).waitFor();
    assert.equal(await owner.getByRole('heading', { name: 'Du har ikke tilgang til å redigere annonsen' }).count(), 0);
    await owner.unroute(listingRequests);
    await owner.getByRole('button', { name: 'Prøv igjen' }).click();
    const field = owner.getByPlaceholder('Hva selger du?');
    await owner.waitForFunction((title) => Array.from(document.querySelectorAll('input'))
      .some((input) => input.placeholder === 'Hva selger du?' && input.value === title), title);
    const { promise: allowListingRefresh, resolve: releaseListingRefresh } = Promise.withResolvers();
    await owner.route(listingRequests, async (route) => {
      if (route.request().method() === 'GET') await allowListingRefresh;
      await route.continue();
    });
    const removeImage = owner.getByRole('button', { name: 'Remove image', exact: true });
    const refreshedLocation = 'Syntetisk oppdatert sted';
    try {
      await admin('/rest/v1/listings?id=eq.' + id, 'PATCH', { location: refreshedLocation });
      const refresh = owner.waitForRequest((request) =>
        request.method() === 'GET' && listingRequests(new URL(request.url())));
      await owner.getByRole('link', { name: 'Forhåndsvis' }).click();
      await refresh;
      await owner.getByRole('link', { name: 'Edit listing' }).click();
      await field.waitFor();
      assert.equal(await removeImage.count(), 3);
      await removeImage.last().click();
      await field.fill(editedTitle);
    } finally {
      releaseListingRefresh();
    }
    await owner.waitForFunction((location) =>
      document.querySelector('input[placeholder="By, Land"]')?.value === location, refreshedLocation);
    assert.equal(await field.inputValue(), editedTitle);
    assert.equal(await removeImage.count(), 2);
    await owner.unroute(listingRequests);
    await owner.getByRole('button', { name: 'Publiser endringer' }).click();
    await owner.getByRole('heading', { name: editedTitle, exact: true }).waitFor();

    await visitor.goto(app + '/browse?q=' + encodeURIComponent(editedTitle));
    const editedListing = visitor.getByRole('link', { name: new RegExp(editedTitle) });
    await editedListing.waitFor();
    assert.equal(await editedListing.getAttribute('href'), detail);
    await editedListing.click();
    await visitor.getByRole('heading', { name: editedTitle, exact: true }).waitFor();
    assert.ok([400, 401, 403, 404].includes((await readImage(secondImagePath)).status), 'Removed image is no longer publicly readable');
    assert.ok((await readImage(coverImagePath)).ok, 'Cover remains publicly readable after editing');
    await owner.getByRole('button', { name: 'Actions' }).click();
    await owner.getByRole('button', { name: 'Avpubliser' }).click();
    await owner.getByRole('link', { name: new RegExp('^Lukket.*' + editedTitle) }).waitFor();

    await visitor.goto(app + detail);
    await visitor.getByRole('heading', { name: 'Listing not available' }).waitFor();
    await visitor.goto(app + '/browse?q=' + encodeURIComponent(title));
    await visitor.getByText('No listings match your search').waitFor();
    assert.ok([400, 401, 403, 404].includes((await readImage()).status), 'Unpublished image denied to anonymous');
    await owner.goto(app + detail);
    await owner.getByRole('heading', { name: editedTitle, exact: true }).waitFor();
    await owner.waitForFunction((alt) => Array.from(document.images).some((img) =>
      img.alt === alt && img.naturalWidth > 0), editedTitle);

    // Switch accounts without clearing browser storage or opening a new context.
    await owner.getByRole('button', { name: 'Logg ut' }).click();
    await owner.waitForURL(app + '/');
    await owner.getByRole('link', { name: 'Logg inn', exact: true }).first().waitFor();
    await login(owner, b);
    await owner.goto(app + '/profile');
    await privateNameInput.waitFor();
    assert.equal(await privateNameInput.inputValue(), '');
    await owner.goto(app + '/my-listings');
    await owner.getByText("You haven't listed anything yet").waitFor();
    await owner.goto(app + detail);
    await owner.getByRole('heading', { name: 'Listing not available' }).waitFor();

    await owner.getByRole('button', { name: 'Logg ut' }).click();
    await owner.waitForURL(app + '/');
    await owner.getByRole('link', { name: 'Logg inn', exact: true }).first().waitFor();
    await login(owner, a);
    await owner.goto(app + '/my-listings');
    await owner.getByRole('heading', { name: editedTitle, exact: true }).waitFor();

    await owner.goto(app + '/messages');
    await owner.getByText('Annonsen er utilgjengelig', { exact: true }).waitFor();
    assert.equal(await owner.getByRole('link', { name: editedTitle, exact: true }).count(), 0);
    await owner.goto(app + '/my-listings');
    await owner.getByRole('heading', { name: editedTitle, exact: true }).waitFor();

    await owner.getByRole('button', { name: 'Actions' }).click();
    await owner.getByRole('link', { name: 'Edit', exact: true }).click();
    const staleEditorTitle = owner.getByPlaceholder('Hva selger du?');
    await staleEditorTitle.fill(editedTitle + ' fra gammel fane');
    const secondTab = await owner.context().newPage();
    const listingsTab = await owner.context().newPage();
    const editorWrites = [];
    const observeEditorWrites = (request) => {
      const url = new URL(request.url());
      if ((listingRequests(url) || uploads(url)) && ['POST', 'PATCH', 'DELETE'].includes(request.method())) {
        editorWrites.push([request.method(), url.pathname]);
      }
    };
    owner.on('request', observeEditorWrites);
    listingsTab.on('request', observeEditorWrites);
    try {
      await listingsTab.goto(app + '/my-listings');
      const staleListing = listingsTab.getByRole('heading', { name: editedTitle, exact: true });
      await staleListing.waitFor();

      await login(secondTab, b);
      const accountError = owner.getByRole('alert').filter({ hasText: 'Kontoen har endret seg.' });
      await owner.getByRole('button', { name: 'Lagre utkast' }).click();
      await accountError.waitFor();
      const imageCount = await uploadedImages.count();
      await imageInput.setInputFiles(images[0]);
      await accountError.nth(1).waitFor();
      assert.equal(await uploadedImages.count(), imageCount);

      await listingsTab.getByRole('button', { name: 'Actions' }).click();
      const staleConfirmation = listingsTab.waitForEvent('dialog').then((dialog) => dialog.accept());
      await Promise.all([staleConfirmation, listingsTab.getByRole('button', { name: 'Slett', exact: true }).click()]);
      await listingsTab.getByRole('alert').filter({ hasText: 'Kontoen har endret seg.' }).waitFor();
      assert.ok(await staleListing.isVisible());
      assert.deepEqual(editorWrites, []);
    } finally {
      owner.off('request', observeEditorWrites);
      await Promise.all([secondTab.close(), listingsTab.close()]);
    }
    await login(owner, a);
    await owner.goto(app + '/my-listings');
    await owner.getByRole('heading', { name: editedTitle, exact: true }).waitFor();
    await owner.getByRole('button', { name: 'Actions' }).click();
    const confirmation = owner.waitForEvent('dialog').then(async (dialog) => {
      await dialog.accept();
      assert.equal(dialog.type(), 'confirm');
      assert.equal(dialog.message(), 'Slette denne annonsen permanent?');
    });
    await Promise.all([confirmation, owner.getByRole('button', { name: 'Slett', exact: true }).click()]);
    await owner.getByText("You haven't listed anything yet").waitFor();
    await owner.goto(app + detail);
    await owner.getByRole('heading', { name: 'Listing not available' }).waitFor();

    await owner.getByRole('button', { name: 'Logg ut' }).click();
    await owner.getByRole('link', { name: 'Logg inn', exact: true }).first().waitFor();
    assert.deepEqual([...outside], [], 'App sends no Base44 or other service requests');
    assert.deepEqual(browserErrors, []);
  } catch (error) {
    if (browserErrors.length) console.error('Browser errors:', browserErrors);
    if (artifactDir) {
      await Promise.all([...pages].map(async ([role, page]) => {
        try {
          await page.screenshot({ path: join(artifactDir, role + '.png'), timeout: 3000 });
        } catch (screenshotError) {
          console.error('Screenshot failed for', role, screenshotError.message);
        }
      }));
    }
    throw error;
  } finally {
    await browser.close();
    if (avatarPaths.size) await admin('/storage/v1/object/seller-avatars', 'DELETE', { prefixes: [...avatarPaths] });
    const cleanup = await Promise.allSettled(users.map((id) => admin('/auth/v1/admin/users/' + id, 'DELETE')));
    if (category) await admin('/rest/v1/categories?id=eq.' + category.id, 'DELETE');
    if (imagePaths.size) await admin('/storage/v1/object/listing-images', 'DELETE', { prefixes: [...imagePaths] });
    const failed = cleanup.filter((result) => result.status === 'rejected');
    if (failed.length) throw new AggregateError(failed.map(({ reason }) => reason), 'Synthetic user cleanup failed');
  }
});
