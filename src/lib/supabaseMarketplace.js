const bucket = 'listing-images';
const avatarBucket = 'seller-avatars';
const sellerProfileFields = 'id,display_name,avatar_path';
const conversationFields = 'id,listing_id,buyer_id,seller_id,created_at';
const messageFields = 'message_id,conversation_id,sender_id,sequence_number,version,iv,ciphertext,ratchet_header,created_at';
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const imageExtensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const fields = 'id,seller_id,title,description,listing_type,price_minor,currency,category_id,condition,location,tags,status,created_at,image_paths,categories(name,slug)';

function listing(row) {
  return {
    ...row,
    price: row.price_minor === null ? null : row.price_minor / 100,
    created_date: row.created_at,
    category: row.categories?.name,
    category_slug: row.categories?.slug,
    images: row.image_paths,
  };
}

function ensureEditorAccount(session, expectedSellerId) {
  if (expectedSellerId != null && session.user.id !== expectedSellerId) {
    throw new Error('Kontoen har endret seg. Last inn siden på nytt.');
  }
}

export function createSupabaseMarketplace(url, anonKey, getSession) {
  async function request(path, { method = 'GET', json, body, headers = {}, signal, accessToken } = {}) {
    signal?.throwIfAborted();
    const token = accessToken ?? (await getSession())?.access_token ?? anonKey;
    signal?.throwIfAborted();
    const response = await fetch(url + path, {
      method, signal, cache: 'no-store', redirect: 'error',
      headers: {
        apikey: anonKey, Authorization: 'Bearer ' + token,
        ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: json === undefined ? body : JSON.stringify(json),
    });
    if (!response.ok) throw new Error('Forespørselen kunne ikke fullføres (' + response.status + ').');
    return response;
  }

  async function rest(table, params, method = 'GET', json = undefined, accessToken = undefined, prefer = 'return=representation') {
    const response = await request('/rest/v1/' + table + '?' + new URLSearchParams(params), {
      method, json, accessToken, headers: { Prefer: prefer },
    });
    return response.json();
  }

  async function change(id, method, payload, expectedSellerId = undefined) {
    const creating = method === 'POST';
    if (!creating) {
      if (typeof id !== 'string' || !id.trim()) throw new Error('Mangler annonse-ID.');
      if (!uuidPattern.test(id)) throw new Error('Ugyldig annonse-ID.');
    }
    const session = await getSession();
    if (!session?.user?.id || !session.access_token) throw new Error('Logg inn for å endre annonser.');
    ensureEditorAccount(session, expectedSellerId);

    const filter = creating ? {} : { id: 'eq.' + id };
    const [row] = await rest('listings', { select: fields, ...filter }, method, payload, session.access_token);
    if (!row) throw new Error('Annonsen finnes ikke eller du mangler tilgang.');
    return listing(row);
  }

  function imagePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  async function profileSession(userId) {
    const session = await getSession();
    if (!session?.user?.id || !session.access_token || !userId) {
      throw new Error('Logg inn for å bruke profilen.');
    }
    ensureEditorAccount(session, userId);
    return session;
  }

  async function favoritesSession(userId) {
    const session = await getSession();
    if (!session?.user?.id || !session.access_token || !userId) {
      throw new Error('Logg inn for å bruke favoritter.');
    }
    ensureEditorAccount(session, userId);
    return session;
  }

  async function messageSession(userId, conversationId) {
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) {
      throw new Error('Ugyldig samtale-ID.');
    }
    return messagingSession(userId);
  }

  async function messagingSession(userId) {
    const session = await getSession();
    if (!session?.user?.id || !session.access_token || !userId) {
      throw new Error('Logg inn for å bruke meldinger.');
    }
    ensureEditorAccount(session, userId);
    return session;
  }

  async function changeFavorite(userId, listingId, method) {
    if (typeof listingId !== 'string' || !uuidPattern.test(listingId)) {
      throw new Error('Ugyldig annonse-ID.');
    }
    const session = await favoritesSession(userId);
    if (method === 'POST') {
      await rest('favorites', { select: 'listing_id', on_conflict: 'user_id,listing_id' },
        'POST', { listing_id: listingId }, session.access_token, 'resolution=ignore-duplicates,return=representation');
    } else {
      await rest('favorites', { select: 'listing_id', user_id: 'eq.' + userId, listing_id: 'eq.' + listingId },
        'DELETE', undefined, session.access_token);
    }
  }

  async function saveProfileName(table, userId, name) {
    const displayName = name.trim();
    const length = Array.from(displayName).length;
    if (length < 1 || length > 80) throw new Error('Bruk et navn på 1–80 tegn.');
    const session = await profileSession(userId);
    const [row] = await rest(table, { select: table === 'seller_profiles' ? sellerProfileFields : 'id,display_name' }, 'POST',
      { display_name: displayName }, session.access_token, 'resolution=merge-duplicates,return=representation');
    if (!row) throw new Error('Kunne ikke lagre profilen.');
    return row;
  }

  return {
    legacy: false,
    categories: () => rest('categories', { order: 'sort_order,name', limit: '200' }),
    async sellerProfile(id) {
      if (typeof id !== 'string' || !uuidPattern.test(id)) return null;
      const [row] = await rest('seller_profiles', { select: sellerProfileFields, id: 'eq.' + id }, 'GET', undefined, anonKey);
      return row ?? null;
    },
    saveSellerName: (userId, name) => saveProfileName('seller_profiles', userId, name),
    async saveSellerAvatar(userId, file) {
      let session = await profileSession(userId);
      let path = null;
      if (file) {
        const extension = imageExtensions.get(file.type);
        if (!extension || !file.size || file.size > 2097152) {
          throw new Error('Velg et JPG-, PNG- eller WebP-bilde på maks 2 MiB.');
        }
        path = userId + '/' + crypto.randomUUID() + '.' + extension;
        await request('/storage/v1/object/' + avatarBucket + '/' + imagePath(path), {
          method: 'POST', body: file, accessToken: session.access_token,
          headers: { 'Content-Type': file.type, 'cache-control': 'no-store' },
        });
        session = await profileSession(userId);
      }
      const [row] = await rest('seller_profiles', { select: sellerProfileFields, id: 'eq.' + userId },
        'PATCH', { avatar_path: path }, session.access_token);
      if (!row) throw new Error('Lagre et offentlig selgernavn først.');
      return row;
    },
    async privateProfile(userId) {
      const session = await profileSession(userId);
      const [row] = await rest('profiles', { select: 'id,display_name', id: 'eq.' + userId }, 'GET', undefined, session.access_token);
      return row ?? null;
    },
    savePrivateName: (userId, name) => saveProfileName('profiles', userId, name),
    async published(limit) {
      return (await rest('listings', {
        select: fields, status: 'eq.published', order: 'created_at.desc', limit: String(limit),
      })).map(listing);
    },
    async conversations(userId) {
      const session = await messagingSession(userId);
      return rest('conversations', {
        select: conversationFields + ',listings(title)', 'listings.status': 'eq.published', order: 'created_at.desc,id',
      }, 'GET', undefined, session.access_token);
    },
    async startConversation(userId, listingId, sellerId) {
      if (typeof listingId !== 'string' || !uuidPattern.test(listingId)) {
        throw new Error('Ugyldig annonse-ID.');
      }
      if (typeof sellerId !== 'string' || !uuidPattern.test(sellerId) || sellerId === userId) {
        throw new Error('Ugyldig mottaker.');
      }
      const session = await messagingSession(userId);
      const [created] = await rest('conversations', {
        select: conversationFields, on_conflict: 'listing_id,buyer_id',
      }, 'POST', { listing_id: listingId, seller_id: sellerId }, session.access_token,
      'resolution=ignore-duplicates,return=representation');
      if (created) return created;

      const activeSession = await messagingSession(userId);
      const [existing] = await rest('conversations', {
        select: conversationFields, listing_id: 'eq.' + listingId,
        buyer_id: 'eq.' + userId, seller_id: 'eq.' + sellerId,
      }, 'GET', undefined, activeSession.access_token);
      if (!existing) throw new Error('Samtalen er ikke tilgjengelig.');
      return existing;
    },
    async messageEnvelopes(userId, conversationId) {
      const session = await messageSession(userId, conversationId);
      return rest('messages', {
        select: messageFields, conversation_id: 'eq.' + conversationId, order: 'created_at.asc,message_id.asc',
      }, 'GET', undefined, session.access_token);
    },
    async storeMessageEnvelope(userId, envelope) {
      const { message_id, conversation_id, sender_id, sequence_number, version, iv, ciphertext, ratchet_header } = envelope;
      if (!userId || sender_id !== userId) throw new Error('Meldingen tilhører en annen avsender.');
      const session = await messageSession(userId, conversation_id);
      const [stored] = await rest('messages', { select: messageFields }, 'POST', {
        message_id, conversation_id, sequence_number, version, iv, ciphertext, ratchet_header,
      }, session.access_token);
      if (!stored || stored.sender_id !== userId || stored.message_id !== message_id) {
        throw new Error('Kunne ikke bekrefte at meldingen ble lagret.');
      }
      return stored;
    },
    async favorites(userId) {
      const session = await favoritesSession(userId);
      return rest('favorites', {
        select: 'listing_id,created_at', user_id: 'eq.' + userId, order: 'created_at.desc,listing_id',
      }, 'GET', undefined, session.access_token);
    },
    async favoriteListings(userId) {
      const session = await favoritesSession(userId);
      const rows = await rest('favorites', {
        select: 'listing_id,listings(id,title,price_minor,currency,image_paths)',
        user_id: 'eq.' + userId,
        'listings.status': 'eq.published',
        order: 'created_at.desc,listing_id',
      }, 'GET', undefined, session.access_token);
      return rows.map(({ listing_id, listings }) => ({
        listingId: listing_id,
        listing: listings ? listing(listings) : null,
      }));
    },
    addFavorite: (userId, listingId) => changeFavorite(userId, listingId, 'POST'),
    removeFavorite: (userId, listingId) => changeFavorite(userId, listingId, 'DELETE'),
    async owned(userId) {
      const session = await getSession();
      if (!session?.user?.id || session.user.id !== userId || !session.access_token) {
        throw new Error('Logg inn for å se dine annonser.');
      }
      return (await rest('listings', {
        select: fields, seller_id: 'eq.' + userId, order: 'created_at.desc', limit: '100',
      }, 'GET', undefined, session.access_token)).map(listing);
    },
    async listing(id) {
      if (typeof id !== 'string' || !uuidPattern.test(id)) return null;
      const [row] = await rest('listings', { select: fields, id: 'eq.' + id });
      return row ? listing(row) : null;
    },
    save(id, value) {
      const { title, description, listing_type, price, currency, category_id, condition,
        location, tags, status, images, seller_id: editorId } = value;
      return change(id, id == null ? 'POST' : 'PATCH', {
        title, description, listing_type, price_minor: Math.round(price * 100), currency, category_id,
        condition, location, tags, status, image_paths: images,
      }, editorId);
    },
    setStatus: (id, status, expectedSellerId = undefined) => change(id, 'PATCH', { status }, expectedSellerId),
    remove: (id, expectedSellerId = undefined) => change(id, 'DELETE', undefined, expectedSellerId),
    async uploadImage(file, expectedSellerId = undefined) {
      const extension = imageExtensions.get(file.type);
      if (!extension || !file.size || file.size > 5242880) {
        throw new Error('Velg et JPG-, PNG- eller WebP-bilde på maks 5 MB.');
      }
      const session = await getSession();
      if (!session?.user?.id || !session.access_token) throw new Error('Logg inn for å laste opp bilder.');
      ensureEditorAccount(session, expectedSellerId);
      const path = session.user.id + '/' + crypto.randomUUID() + '.' + extension;
      await request('/storage/v1/object/' + bucket + '/' + imagePath(path), {
        method: 'POST', body: file, accessToken: session.access_token,
        headers: { 'Content-Type': file.type, 'cache-control': 'no-store' },
      });
      return path;
    },
    async downloadImage(path, signal) {
      const response = await request('/storage/v1/object/authenticated/' + bucket + '/' + imagePath(path), { signal });
      return response.blob();
    },
    async downloadSellerAvatar(path, signal) {
      const response = await request('/storage/v1/object/authenticated/' + avatarBucket + '/' + imagePath(path), {
        signal, accessToken: anonKey,
      });
      return response.blob();
    },
  };
}
