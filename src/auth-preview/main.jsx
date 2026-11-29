import { createSupabaseAuth } from '@/lib/supabaseAuth';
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
const url = 'http://127.0.0.1:54321';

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

  const { auth, getSession, confirmed, recoveryReady } = await createSupabaseAuth(url, anonKey);
  if (confirmed) {
    window.location.replace('/');
    return;
  }

  root.render(
    <AuthProvider
      auth={auth}
      getPublicSettings={async () => null}
      hasAuthToken={async () => Boolean(await getSession())}
    >
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Account />} />
          <Route path="/login" element={<Login auth={auth} showGoogle={false} />} />
          <Route path="/register" element={<Register auth={auth} showGoogle={false} confirmationViaLink />} />
          <Route path="/forgot-password" element={<ForgotPassword auth={auth} />} />
          <Route path="/reset-password" element={<ResetPassword auth={auth} recoveryReady={recoveryReady} />} />
          <Route path="/auth/confirm" element={<main><h1>Ugyldig bekreftelseslenke</h1><Link to="/login">Logg inn</Link></main>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>,
  );
}

const root = createRoot(document.getElementById('root'));
mount(root).catch(() => root.render(<p>Kunne ikke starte lokal Auth.</p>));
