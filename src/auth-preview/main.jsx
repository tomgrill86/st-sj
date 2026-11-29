import { GoTrueClient } from '@supabase/auth-js';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import '@/index.css';

const origin = 'http://127.0.0.1:5173';
const url = 'http://127.0.0.1:54321/auth/v1';

async function data(operation) {
  const { data: result, error } = await operation;
  if (error) throw error;
  return result;
}

function Account() {
  const { isLoadingAuth, isLoadingPublicSettings, user, logout } = useAuth();
  const [logoutError, setLogoutError] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);

  if (isLoadingAuth || isLoadingPublicSettings) return <p>Laster sesjon…</p>;
  if (!user && !logoutError && !logoutPending) return <Navigate to="/login" replace />;

  return (
    <main>
      <h1>STÆSJ testkonto</h1>
      {user && <p>{user.email}</p>}
      <button type="button" disabled={logoutPending} onClick={async () => {
        setLogoutPending(true);
        setLogoutError(false);
        try {
          await logout(false);
          window.location.replace('/login');
        } catch {
          setLogoutError(true);
          setLogoutPending(false);
        }
      }}>Logg ut</button>
      {logoutError && <p role="alert">Kunne ikke bekrefte utlogging.</p>}
    </main>
  );
}

async function mount(root) {
  const anonKey = import.meta.env.VITE_LOCAL_SUPABASE_ANON_KEY;
  if (!import.meta.env.DEV || import.meta.env.MODE !== 'auth-preview' ||
      window.location.origin !== origin || !anonKey) {
    root.render(<p>Forhåndsvisningen krever en lokal Supabase-instans.</p>);
    return;
  }

  const options = {
    url,
    headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey },
    flowType: 'pkce',
    detectSessionInUrl: false,
  };
  const session = new GoTrueClient({ ...options, storageKey: 'staesj-local-auth' });
  // Keep password recovery on its own storage key so it cannot unlock the account screen.
  const recovery = new GoTrueClient({
    ...options,
    storageKey: 'staesj-local-recovery',
    autoRefreshToken: false,
  });

  const { pathname, search } = window.location;
  let recoveryUserId;
  if (pathname === '/auth/confirm' || pathname === '/reset-password') {
    const callback = new URLSearchParams(search);
    const code = callback.get('code');
    const flowId = callback.get('sb_flow_id') ?? undefined;
    window.history.replaceState(null, '', pathname);
    if (code && pathname === '/auth/confirm') {
      const { data: result, error } = await session.exchangeCodeForSession(code, { flowId });
      if (!error && result.session && !result.redirectType) {
        window.location.replace('/');
        return;
      }
      if (result?.session) await data(session.signOut({ scope: 'local' }));
    }
    if (code && pathname === '/reset-password') {
      const { data: result, error } = await recovery.exchangeCodeForSession(code, { flowId });
      if (!error && result.session && result.redirectType === 'recovery') {
        recoveryUserId = result.session.user.id;
      } else if (result?.session) {
        await data(recovery.signOut({ scope: 'local' }));
      }
    }
  }

  const auth = {
    loginViaEmailPassword: (email, password) => data(session.signInWithPassword({ email, password })),
    register: ({ email, password }) => data(session.signUp({
      email,
      password,
      options: { emailRedirectTo: origin + '/auth/confirm' },
    })),
    resetPasswordRequest: (email) =>
      data(recovery.resetPasswordForEmail(email, { redirectTo: origin + '/reset-password' })),
    async resetPassword({ newPassword }) {
      const { user } = await data(recovery.getUser());
      if (!recoveryUserId || recoveryUserId !== user?.id) throw new Error('Åpne en gyldig lenke.');
      await data(recovery.updateUser({ password: newPassword }));
      recoveryUserId = undefined;
      await data(recovery.signOut({ scope: 'local' }));
    },
    async me() {
      return (await data(session.getUser())).user;
    },
    logout: () => data(session.signOut({ scope: 'local' })),
  };

  root.render(
    <AuthProvider
      auth={auth}
      getPublicSettings={async () => null}
      hasAuthToken={async () => Boolean((await data(session.getSession())).session)}
    >
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Account />} />
          <Route path="/login" element={<Login auth={auth} showGoogle={false} />} />
          <Route path="/register" element={<Register auth={auth} showGoogle={false} confirmationViaLink />} />
          <Route path="/forgot-password" element={<ForgotPassword auth={auth} />} />
          <Route path="/reset-password" element={<ResetPassword auth={auth} recoveryReady={Boolean(recoveryUserId)} />} />
          <Route path="/auth/confirm" element={<main><h1>Ugyldig bekreftelseslenke</h1><Link to="/login">Logg inn</Link></main>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>,
  );
}

const root = createRoot(document.getElementById('root'));
mount(root).catch(() => root.render(<p>Kunne ikke starte lokal Auth.</p>));
