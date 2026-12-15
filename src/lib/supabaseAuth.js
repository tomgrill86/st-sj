import { GoTrueClient } from '@supabase/auth-js';

async function data(operation) {
  const { data: result, error } = await operation;
  if (error) throw error;
  return result;
}

async function clearLocalSession(client) {
  const { error } = await client.signOut({ scope: 'local' });
  // Local sign-out can clear the browser session even if server revocation fails.
  if (error && (await data(client.getSession())).session) throw error;
}

export async function createSupabaseAuth(url, anonKey) {
  const origin = window.location.origin;
  const options = {
    url: url + '/auth/v1',
    headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey },
    flowType: /** @type {const} */ ('pkce'),
    detectSessionInUrl: false,
  };
  const session = new GoTrueClient({ ...options, storageKey: 'staesj-auth:' + url });
  const recovery = new GoTrueClient({
    ...options, storageKey: 'staesj-recovery:' + url, autoRefreshToken: false,
  });

  const { pathname, search } = window.location;
  let recoveryUserId;
  let confirmed = false;
  if (pathname === '/auth/confirm' || pathname === '/reset-password') {
    const callback = new URLSearchParams(search);
    const code = callback.get('code');
    const flowId = callback.get('sb_flow_id') ?? undefined;
    window.history.replaceState(null, '', pathname);
    if (code) {
      const client = pathname === '/auth/confirm' ? session : recovery;
      const { data: result, error } = await client.exchangeCodeForSession(code, { flowId });
      if (!error && result.session) {
        if (client === session && !result.redirectType) confirmed = true;
        else if (client === recovery && result.redirectType === 'recovery') recoveryUserId = result.session.user.id;
        else await data(client.signOut({ scope: 'local' }));
      }
    }
  }

  const getSession = async () => (await data(session.getSession())).session;
  const auth = {
    loginViaEmailPassword: (email, password) => data(session.signInWithPassword({ email, password })),
    register: ({ email, password }) => data(session.signUp({
      email, password, options: { emailRedirectTo: origin + '/auth/confirm' },
    })),
    resetPasswordRequest: (email) =>
      data(recovery.resetPasswordForEmail(email, { redirectTo: origin + '/reset-password' })),
    async resetPassword({ newPassword }) {
      const { user } = await data(recovery.getUser());
      if (!recoveryUserId || recoveryUserId !== user?.id) throw new Error('Åpne en gyldig lenke.');
      await data(recovery.updateUser({ password: newPassword }));
      recoveryUserId = undefined;
      await clearLocalSession(recovery);
    },
    async me() {
      const { user } = await data(session.getUser());
      if (!user) return null;
      return {
        id: user.id, email: user.email,
        role: user.app_metadata?.role === 'admin' ? 'admin' : 'user',
      };
    },
    async logout(redirect) {
      await clearLocalSession(session);
      if (redirect) window.location.replace('/');
    },
    redirectToLogin(returnTo) {
      const { pathname, search } = new URL(returnTo, origin);
      window.location.assign('/login?returnTo=' + encodeURIComponent(pathname + search));
    },
  };

  function subscribeToSessionAccount(onAccount) {
    const { data: { subscription } } = session.onAuthStateChange((_, current) => {
      onAccount(current?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }

  return { auth, getSession, subscribeToSessionAccount, confirmed, recoveryReady: Boolean(recoveryUserId) };
}
