import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/App.jsx';
import { createSupabaseAuth } from '@/lib/supabaseAuth';
import { createSupabaseMarketplace } from '@/lib/supabaseMarketplace';
import '@/index.css';

const root = ReactDOM.createRoot(document.getElementById('root'));

async function start() {
  if (import.meta.env.MODE === 'base44-legacy') {
    const { base44Marketplace } = await import('@/lib/base44Marketplace');
    root.render(<App market={base44Marketplace} />);
    return;
  }

  const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    root.render(<main className="mx-auto max-w-xl p-8"><h1>Supabase mangler konfigurasjon</h1></main>);
    return;
  }
  const backend = await createSupabaseAuth(url, key);
  const market = createSupabaseMarketplace(url, key, backend.getSession);
  root.render(<App backend={backend} market={market} />);
}

start().catch(() => root.render(<main className="p-8"><h1>Kunne ikke starte STÆSJ</h1></main>));
