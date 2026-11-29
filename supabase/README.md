# Lokal utvikling av STÆSJ med Supabase

Kjør `supabase start` fra repoets rot med Supabase CLI og Docker. Kommandoen
starter et lokalt testmiljø med PostgreSQL, Auth og Mailpit. Bruk
`supabase test db` for tilgangstestene med syntetiske profiler og annonser.

REST-testen oppretter to syntetiske Auth-brukere og én kategori i det lokale
testmiljøet. Den logger inn som hver bruker og sjekker databasepolicyene med
deres egne tilgangstokener og som anonym. Radene ryddes opp etter testen.
Kjør den fra repoets rot med nøklene fra det lokale testmiljøet:

```bash
(
  eval "$(supabase status -o env)"
  SUPABASE_ANON_KEY="${ANON_KEY:?}" SUPABASE_SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY:?}" \
    node --test supabase/integration/marketplace-api.test.mjs
)
```

For Auth-forhåndsvisningen, sett `VITE_LOCAL_SUPABASE_ANON_KEY` til den
lokale `ANON_KEY` fra `supabase status -o env` og kjør `npm run dev:auth-preview`.
Åpne `http://127.0.0.1:5173`. Mailpit på `http://127.0.0.1:54324` viser
bekreftelses- og gjenopprettingslenkene for testbrukere. Åpne lenken i samme
nettleserkontekst slik at PKCE-verifikatoren er tilgjengelig.

Forhåndsvisningen bruker appens AuthContext og skjemaer med lokal Supabase
Auth. Markedsplassens ordinære inngang og dataflyt bruker foreløpig Base44.
