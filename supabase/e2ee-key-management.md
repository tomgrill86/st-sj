# Nøkkelhåndtering for meldinger

**Beslutningsgrunnlag til sak #3 · 15. desember 2026 · avventer godkjenning**

Supabase håndhever deltakertilgang og setter avsender-ID fra Auth. REST-testen
verifiserer kryptert sending og mottak mellom syntetiske kontoer med midlertidige
nøkkelpar. I appen er samtalestart og samtalelisten koblet til Supabase.
Kryptert sending og mottak i appen avhenger av en godkjent nøkkelmodell.
Den eksisterende klientmodulen bruker en langtidsnøkkel og en stabil
samtalenøkkel. Kompromittering av langtidsnøkkelen kan derfor berøre eldre meldinger.

## Foreslått verifisering av motparten

Bruk en verifiseringskode avledet fra begge deltakernes offentlige
identitetsnøkler. Deltakerne sammenligner koden via en separat kanal de stoler
på før første krypterte sending. Klienten husker den bekreftede nøkkelen per
konto og motpart. Ved nøkkelendring sperres sending inntil den nye koden er
bekreftet. Supabase kan gjøre offentlige nøkler tilgjengelige for deltakere
med RLS. Sammenligningen utenfor meldingsflyten gir deltakerne en egen kontroll
av hvem nøklene tilhører. [Signal X3DH, Authentication](https://signal.org/docs/specifications/x3dh/#authentication)

## Valg for ny enhet og nøkkeltap

| Alternativ | Konsekvens |
| --- | --- |
| Kryptert sikkerhetskopi med separat gjenopprettingskode | En ny enhet kan gjenopprette samme identitetsnøkkel og lese historikken med den gyldige koden. Supabase oppbevarer bare den krypterte kopien. Hvis både koden og alle tilgjengelige kopier av den private nøkkelen går tapt, blir historikken utilgjengelig. |
| Lokal nøkkel på én enhet | Færre deler å drifte. Ved tap av enheten eller nettleserens lokale data blir historikken utilgjengelig. En ny identitetsnøkkel må bekreftes av motparten før videre sending. |

Forslaget er kryptert sikkerhetskopi med en separat, tilfeldig
gjenopprettingskode. Den beholdes av brukeren, og appen låser opp nøkkelen lokalt.
En vanlig tilbakestilling av Supabase-passordet gir bare tilgang til kontoen.
Ved oppretting av ny identitet er historikk som krever den gamle nøkkelen
fortsatt låst. Avklar godkjenning av både motpartsverifisering og
gjenopprettingsmodell før de kobles til appen.

## Verifisering før meldingsflyten kan godkjennes

- Bruk to syntetiske kontoer i separate nettleserkontekster. Bekreft motpartens
  kode, send og les en melding. Kontroller at nettverk og database bare
  inneholder kryptert meldingsinnhold.
- Kontroller at ukjent eller endret motpartsnøkkel sperrer sending frem til
  bekreftelse. En tredje konto og en anonym klient skal avvises ved lesing.
- Bytt konto i samme nettleser, også fra en annen fane. Den nye kontoen skal
  hverken få tidligere kontos dekrypterte visning eller kunne sende med dens
  identitet. Bevar replay-beskyttelsen ved omlasting.
- Test godkjent gjenoppretting på en ny enhet med både gyldig og ugyldig kode.
  Test at vanlig passordtilbakestilling lar kryptert historikk forbli låst.
