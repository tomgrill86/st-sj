import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { MailWarning } from 'lucide-react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import AuthLayout from '@/components/AuthLayout';
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import Layout from '@/components/marketplace/Layout';
import Home from '@/pages/Home';
import Browse from '@/pages/Browse';
import ListingDetail from '@/pages/ListingDetail';
import SellerProfile from '@/pages/SellerProfile';
import PublicSellerProfile from '@/pages/PublicSellerProfile';
import Sell from '@/pages/Sell';
import MyListings from '@/pages/MyListings';
import Account from '@/pages/Account';
import { ThemeProvider } from 'next-themes';
import Profile from '@/pages/Profile';
import Favorites from '@/pages/Favorites';
import SupabaseFavorites from '@/pages/SupabaseFavorites';
import Messages from '@/pages/Messages';
import SupabaseConversations from '@/pages/SupabaseConversations';
import Admin from '@/pages/Admin';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import { MarketplaceDataProvider } from '@/lib/marketplaceData';
import { safeReturnTo } from '@/lib/authReturnTo';

// STÆSJ marketplace root — router & auth gate
const Unavailable = () => (
  <section className="mx-auto max-w-3xl px-4 py-12">
    <h1 className="text-2xl font-semibold">Funksjonen er ikke tilgjengelig</h1>
    <Link to="/browse" className="mt-4 inline-block underline">Til annonser</Link>
  </section>
);

const EmailConfirmationUnavailable = () => (
  <AuthLayout icon={MailWarning} title="Kunne ikke bekrefte e-postadressen">
    <p className="text-sm text-foreground">
      Åpne den nyeste bekreftelseslenken i samme nettleser som du registrerte deg i.
    </p>
    <div className="mt-4 flex flex-wrap gap-4 text-sm text-primary">
      <Link to="/register" className="underline">Til registrering</Link>
      <Link to="/login" className="underline">Til innlogging</Link>
    </div>
  </AuthLayout>
);

const AuthenticatedApp = ({ backend, legacy }) => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();
  const { pathname, search } = useLocation();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      // Redirect to login automatically
      navigateToLogin();
      return null;
    }
  }

  const auth = backend?.auth;
  const legacyPage = (page) => legacy ? page : <Unavailable />;
  const confirmationPage = legacy ? <Unavailable /> : <EmailConfirmationUnavailable />;
  const login = legacy ? '/login' : '/login?' + new URLSearchParams({
    returnTo: safeReturnTo(pathname + search),
  });
  return (
    <Routes>
      <Route path="/login" element={<Login auth={auth} showGoogle={legacy} />} />
      <Route path="/register" element={<Register auth={auth} showGoogle={legacy} confirmationViaLink={!legacy} />} />
      <Route path="/forgot-password" element={<ForgotPassword auth={auth} />} />
      <Route path="/reset-password" element={<ResetPassword auth={auth} recoveryReady={backend?.recoveryReady ?? null} />} />

      <Route path="/auth/confirm" element={backend?.confirmed ? <Navigate to="/" replace /> : confirmationPage} />
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/browse" element={<Browse />} />
        <Route path="/listing/:id" element={<ListingDetail />} />
        <Route path="/seller/:id" element={legacy ? <SellerProfile /> : <PublicSellerProfile />} />

        <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to={login} replace />} />}>
          <Route path="/sell" element={<Sell />} />
          <Route path="/my-listings" element={<MyListings />} />
          <Route path="/profile" element={legacy ? <Profile /> : <Account />} />
          <Route path="/favorites" element={legacy ? <Favorites /> : <SupabaseFavorites />} />
          <Route path="/messages" element={legacy ? <Messages /> : <SupabaseConversations subscribeToSessionAccount={backend.subscribeToSessionAccount} />} />
          <Route path="/admin" element={legacyPage(<Admin />)} />
        </Route>
      </Route>

      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App({ backend, market }) {
  const authOptions = backend ? {
    auth: backend.auth, getPublicSettings: async () => null,
    hasAuthToken: async () => Boolean(await backend.getSession()),
  } : {};

  return (
    <AuthProvider {...authOptions}>
      <MarketplaceDataProvider value={market}>
        <QueryClientProvider client={queryClientInstance}>
          <ThemeProvider attribute="class" storageKey="staesj-theme" defaultTheme="system">
            <Router>
              <ScrollToTop />
              <AuthenticatedApp backend={backend} legacy={market.legacy} />
            </Router>
            <Toaster />
          </ThemeProvider>
        </QueryClientProvider>
      </MarketplaceDataProvider>
    </AuthProvider>
  )
}

export default App
