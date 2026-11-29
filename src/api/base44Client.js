import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';

let legacyClient;

// The SDK can send analytics during construction. Initialize it only when
// a caller explicitly launches the legacy app.
export const base44 = /** @type {ReturnType<typeof createClient>} */ (new Proxy({}, {
  get(_target, property) {
    if (import.meta.env.MODE !== 'base44-legacy') {
      throw new Error('Base44 is available only in legacy mode');
    }
    const { appId, token, functionsVersion, appBaseUrl } = appParams;
    legacyClient ??= createClient({
      appId,
      token,
      functionsVersion,
      serverUrl: '',
      requiresAuth: false,
      appBaseUrl,
    });
    return Reflect.get(legacyClient, property);
  },
}));
