# STÆSJ

STÆSJ er en norsk markedsplass. Utvikling under migreringen skjer på
`migration/remove-base44`. Se [AGENTS.md](AGENTS.md) for arbeidsregler og
migreringsplan og [Supabase-veiledningen](supabase/README.md) for lokal kjøring
med Docker, syntetiske testdata og Mailpit.

## Lokale kontroller

Bruk Node.js 22. Kjør fra repoets rot:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm audit --audit-level=low
```

`npm test` kjører testene for ende-til-ende-kryptering (E2EE) og
Supabase-klienten for markedsplassen. For databasepolicyer, REST, innlogging og
markedsplassflyten i Chromium, følg Supabase-veiledningen og stegene i
[Supabase-valideringen](.github/workflows/supabase-tests.yml).

## GitHub Actions

[Node.js CI](.github/workflows/node.js.yml) kjører kontrollene over ved push
til migreringsbranchen. Supabase-valideringen kjører ved push til samme
branch når relevante filer endres. Den starter Supabase på testmaskinen og
bruker lokale testnøkler. Se [branchens Actions-kjøringer](https://github.com/tomgrill86/st-sj/actions?query=branch%3Amigration%2Fremove-base44)
for kjøringsstatus og commit-SHA.

Base44-kode er migreringsreferanse. Bruk det lokale Supabase-miljøet for
testing, og følg grensene i AGENTS.md for merge, deploy og produksjonsdata.
