# Lokal utvikling av STÆSJ med Supabase

Kjør `supabase start` fra repoets rot med Supabase CLI og Docker. Kommandoen
starter et lokalt testmiljø med PostgreSQL, Auth og Mailpit. Bruk
`supabase test db` for tilgangstestene med syntetiske profiler og annonser.

For Auth-forhåndsvisningen, sett `VITE_LOCAL_SUPABASE_ANON_KEY` til den
lokale `ANON_KEY` fra `supabase status -o env` og kjør `npm run dev:auth-preview`.
Åpne `http://127.0.0.1:5173`. Mailpit på `http://127.0.0.1:54324` viser
bekreftelses- og gjenopprettingslenkene for testbrukere. Åpne lenken i samme
nettleserkontekst slik at PKCE-verifikatoren er tilgjengelig.

Forhåndsvisningen bruker appens AuthContext og skjemaer med lokal Supabase
Auth. Markedsplassens ordinære inngang og dataflyt bruker foreløpig Base44.
