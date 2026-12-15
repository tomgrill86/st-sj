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

Den ordinære appen bruker Supabase for e-postinnlogging, annonser,
kategorier og bilder. Start den med `npm run dev -- --host 127.0.0.1 --strictPort`
og sett `VITE_SUPABASE_URL=http://127.0.0.1:54321` og
`VITE_SUPABASE_ANON_KEY` til den lokale klientnøkkelen. Base44 kan bare
velges eksplisitt med Vite-modusen `base44-legacy`.

Kjør `node --test supabase/integration/marketplace-browser.test.mjs` med
den ordinære Vite-serveren og de samme lokale testnøklene som for REST-testen.
Denne testen krever Chromium fra `npx playwright install chromium`.
Den dekker også at eieren kan bekrefte sletting av den syntetiske annonsen i
Mine annonser, og at annonsen deretter er borte fra listen og detaljsiden.
Ved kontobytte i samme nettleser skal den avpubliserte annonsen bare vises
for eieren.
Med samme ordinære Vite-server og Chromium kan du kjøre
`node --test supabase/integration/auth-browser.test.mjs`. Den bruker lokal
Mailpit til å bekrefte e-post og gjenopprette passord, og sjekker tilgangen
til Mine annonser før og etter innlogging. Testen feiler hvis nettleseren
forsøker å bruke Base44 eller andre uventede tjenester. Eksterne fontkall
blokkeres uten å telle som testfeil.

Annonsenes bilder ligger i en privat bucket. Ny nedlasting sjekker alltid om
bildet tilhører brukeren eller en publisert annonse. Bilder som er lastet opp
uten å bli knyttet til en annonse, blir værende private.
Nettlesertesten bekrefter at et bilde som fjernes fra en publisert annonse,
mister offentlig tilgang, mens annonsens forsidebilde fortsatt kan lastes ned.

Selgeravatarer lastes opp til den private bucketen `seller-avatars`, under
eierens Auth-ID. Bucketen tar JPG, PNG og WebP på opptil 2 MiB.
Bare eieren kan lese et bilde som ikke er valgt på en offentlig selgerprofil.
REST-testen verifiserer lesetilgang før bildet velges, mens det er valgt,
og etter at eieren fjerner koblingen.

`public.favorites` knytter innloggede brukere til publiserte annonser.
Auth setter eieren, og hver bruker kan bare lese og slette egne favoritter.
`supabase test db` dekker oppretting, listing, sletting, duplikater og tilgang
som anonym og som en annen syntetisk konto.

`public.conversations` lagrer deltakerne i en samtale om en annonse.
Supabase Auth setter kjøperens ID, og RLS krever at mottakeren er selgeren
av den publiserte annonsen. Bare de to deltakerne kan lese samtalen.
`supabase test db` verifiserer disse reglene med syntetiske kontoer.
Tabellen lagrer samtalemetadata. Meldingsinnhold og integrasjon med E2EE-modulen
inngår i senere steg.

`public.messages` lagrer feltene fra den eksisterende E2EE-kuverten.
Auth setter avsenderen, og bare samtaledeltakerne kan lese og legge inn kuverter.
Databasetestene bruker syntetiske kuvertfelt. De eksisterende E2EE-testene
verifiserer kryptering og dekryptering i klientmodulen. Appens meldingsflyt
må fortsatt kobles til modulen og Supabase.

REST-testen verifiserer også at en kuvert kryptert med den eksisterende
E2EE-modulen kan lagres av kjøperen, leses og dekrypteres av selgeren.
Testen bruker midlertidige nøkkelpar i minnet og syntetiske kontoer.

Når meldingsklienten kobles til E2EE, opprett replay-lageret med
`createIndexedDbStore({ accountId })` og den aktive Supabase-kontoens ID.
Lageret lagrer behandlede meldings-ID-er per konto. Det lagrer verken
meldingsinnhold eller kryptografiske nøkler.

Se [beslutningsgrunnlaget for nøkkelhåndtering](e2ee-key-management.md) for
motpartsverifisering, gjenoppretting og ende-til-ende-kontroller i sak #3.
