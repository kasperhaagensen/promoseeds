# Promo Seeds – nyt design

Ny forside til [promoseeds.flowers](https://promoseeds.flowers), kørt som en Cloudflare Worker.

## Struktur

- `public/index.html` – selve forsiden (statisk HTML + inline CSS).
- `public/krydderurter/`, `public/groentsager/`, `public/blomster/`, `public/blandinger/`, `public/specialiteter/` – frøtyperne. Ret dem i `scripts/froetyper.json`, og kør `npm run build:sider`. `"skjult": true` tager en sort af siden uden at slette den. Kør den også, når top eller bund ændres i forsiden.
- Forsidens tre aktuelle frøsorter vælges af `public/js/saatid.js` ud fra datoen. Såtiderne står i `scripts/saatider.json`. Uden den fil vises afsnittet ikke.
- `public/froeposer/` – frøposer. Ret siden i `scripts/froeposer.json`, og kør `npm run build:sider`.
- `public/froegaver/` – frøgaver. Tekster og fotos rettes i `scripts/froegaver.json`, priser i `scripts/priser.json` (samme `navn`). Forsidens kort Gaveæsker og Plantekit viser tilfældige gaver herfra.
- `public/froefabrik/` – frøfabrikken. Rettes i `scripts/froefabrik.json`.
- `public/kundecases/` – samme eksempler som på frøposesiden, fra `scripts/froeposer.json`.
- `public/filer/` – trykskabeloner. Erstat en fil med samme navn for at opdatere den.
- `public/priser/` – kundepriser. Ret priserne i `scripts/priser.json`, og kør `npm run build:sider`.
- `public/kontakt/` – kontaktformularen. Den ligger i `scripts/build-sider.mjs` og sender til `POST /api/kontakt` (`src/contact.js`).
- `src/index.js` – Worker, der serverer siden og modtager til- og afmeldinger til nyhedsbrevet på `POST /api/newsletter`.
- `wrangler.json` – Cloudflare-konfiguration, inkl. Hyperdrive-binding `HYPERDRIVE` til PlanetScale Postgres-databasen `promoseds`.
- `schema.sql` – tabellen `newsletter_subscribers`. Den oprettes også automatisk ved første tilmelding.

## Sprog

Dansk er kilden. Norsk, svensk, finsk og engelsk ligger på `/no/`, `/sv/`, `/fi/` og `/en/` og bygges ud fra de danske sider med `npm run build:sider`.

- Oversættelserne står i `scripts/oversaettelser.json` med den danske tekst som nøgle. `"="` betyder, at teksten er ens på alle sprog.
- Når en dansk tekst ændres, viser `npm run build:sider`, hvilke tekster der mangler at blive oversat. Indtil da står de på dansk på de øvrige sprog.
- Kroner vises kun på dansk. Europriserne er listepriser i `scripts/priser.json` og regnes ikke om. I andre tekster skrives begge som `{{17 øre||0,023 €}}`.
- Mails til forhandlere ligger i `src/mails.js`, og sprogvælgeren og reglerne i `src/oversaet.js`.
- Teksterne i forhandlernes prisliste ligger uden beløb i `scripts/oversaettelser-prisliste.json`. Prisfilen i R2 kan have egne under `oversaettelser`, som så gælder.
- Skriv tal på dansk (10.000 og 62,09) i alle sprog. På engelsk vises de som 10,000 og 62.09.
- Når det endelige domæne er valgt, bør siderne have `hreflang`-links med fulde adresser.

## Ubivox

Formularen på forsiden kan både tilmelde og afmelde på Ubivox-listen **Nyhedsbrev** (`UBIVOX_LIST` i `wrangler.json`).
Den bruger Ubivox' REST-API: <https://documentation.ubivox.com/>.

- **Tilmelding:** Listen har double opt-in, så kontakten bliver først aktiv efter bekræftelse.
- **Afmelding:** Kontakten får status `removed` på denne ene liste. Listen har `block_subscribe` slået til,
  så en afmeldt adresse kan ikke tilmeldes igen via formularen.

Tilføj disse som **Secret** i Cloudflare (Workers & Pages → promoseeds → Settings → Variables and Secrets):

| Navn | Værdi |
|---|---|
| `UBIVOX_API_KEY` | API-nøglen fra Ubivox' kontooplysninger |
| `UBIVOX_PASSWORD` | API secret samme sted |

`GET /api/newsletter/status` viser, om nøglerne er sat, og om siden kan logge ind i Ubivox.

`keep_vars` i `wrangler.json` sørger for, at variabler sat i Cloudflare ikke slettes ved udrulning.
Databasen er kun en kopi. Fejl gemmes i `ubivox_error`, og afmeldinger får tidsstempel i `unsubscribed_at`.

## Kontaktformular

Mailen sendes med Cloudflare Email Service fra `CONTACT_FROM` til `CONTACT_TO` (`wrangler.json`), og svar går til kunden.
Det kræver i Cloudflare under Compute → Email Service:

- **Email Sending:** `web.promoseeds.flowers` er tilføjet som afsenderdomæne.
- **Destination addresses:** `info@promoseeds.flowers` er tilføjet og bekræftet (krav på Workers Free).

## Forhandlerlogin

- `src/auth.js`: login, adgangskoder og oprettelse på `/forhandler/opret/`. `ADMIN_EMAIL` i `wrangler.json` oprettes som admin uden adgangskode, som så vælges via et link på mail. Skriv aldrig adgangskoder i koden.
- `src/forhandler.js`: siderne bag login (priser, Test din grafik, fotoarkiv, og for admin: Forhandlere og Læg filer op). Rammen bygges til `src/sider.js`.
- En ny forhandler giver en mail til `CONTACT_TO`, tilmeldes nyhedsbrevet og skal godkendes af admin på `/forhandler/brugere/`.
- Priser og fotos ligger i den private R2-bøtte `promoseeds-fotoarkiv` og må ikke lægges i repoet. De lægges op på `/forhandler/filer/`.
- Man logges ud efter 15 minutter uden aktivitet (`IDLE_MINUTES` i `src/auth.js`, `public/js/aktiv.js`) og senest efter 12 timer.
- Prislisten som PDF ligger som `data/katalog.pdf` i samme bøtte og hentes på `/forhandler/priser/katalog.pdf`.
- `public/js/grafiktest.js` kontrollerer trykfiler i browseren med pdf.js og pdf-lib (`public/js/pdf/`).
- `public/js/grafikark.js` ("Gør filen klar") samler forside og bagside, placerer klippehjørner, sætter NL-nummer og Lot nr. ind (3 pt, kan ændres) og laver PDF'en i browseren. Verdana må ikke ligge på siden, så den hentes fra brugerens computer (Chrome og Edge). Ellers bruges DejaVu Sans.
- `public/js/rgb-cmyk.js` omregner RGB til CMYK i browseren med tabellen `public/js/pdf/rgb-fogra39.bin`, som laves af `scripts/lav-farvetabel.py`. Skift profilen dér, hvis trykkeriet kræver en anden.
- `src/forlaeng.js` og `public/js/forlaeng.js`: prøve for admin, hvor AI (Workers AI, FLUX.2 klein 9B) forlænger grafikken ud til trykkanten. Højst 5 billeder om dagen, så det holder sig inden for den gratis kvote.
- Kundelisten ligger på `/forhandler/kunder/` og kan kun ses af admin. En kunde kan have flere brugere. Nye brugere får et engangslink (14 dage) og vælger selv adgangskode: mindst 8 tegn med bogstaver, tal og et stort bogstav, og mindst 12 tegn for admin (`src/auth.js`).
- Mails til forhandlere (invitation, godkendelse og glemt adgangskode) kræver Workers Paid. På Workers Free sendes der kun til bekræftede adresser.

## Udrulning

Workeren `promoseeds` bygges af Cloudflare fra `main`. Manuelt: `npm install` og `npx wrangler deploy`.

## Mangler

- Rigtige produktfotos i stedet for pladsholderne `[Foto: …]`.
- Links (`href="#"`) skal pege på de rigtige undersider.

## Landedomæner

Forsiden på `promoseeds.se` sender videre til `/sv/` og `promoseeds.no` til `/no/` (`home()` i `src/index.js`). Vælger man selv dansk i sprogmenuen, bliver man på den danske forside. Derfor kører `/` gennem Workeren (`run_worker_first` i `wrangler.json`).

## Produkter i fotoarkivet

Admin retter tekst og foto på produkterne under `/forhandler/fotoarkiv/` (`src/produkter.js`). Rettelserne ligger i R2 (`data/varer.json` og `vare/`) og lægges oven på de byggede sider, når de vises. Grundteksterne kommer stadig fra `scripts/*.json`. Derfor kører produktsiderne gennem Workeren (`run_worker_first`). Workers Free har 100.000 kald om dagen.

Admin kan også oprette og slette egne produkter og kategorier. De ligger i samme fil og sættes ind ved `<!--nye:…-->` på siderne. Kortene tegnes af `src/kort.js`, som også bruges af bygningen. En ny kategori under Frøposer får sin egen side ud fra skabelonen `kategoriside` i `src/sider.js` og plads i menuen, og en under Frøgaver bliver et afsnit på `/froegaver/`. Den vises først, når der er et produkt i den.

Admin skriver på dansk, og `src/oversaetter.js` oversætter til de andre sprog, når der gemmes. Ordbogen bruges først og derefter Workers AI (binding `AI`). Der er et loft på 2.000 neurons om dagen, så det sammen med AI-billederne holder sig inden for de gratis 10.000. En oversættelse, som admin selv har rettet, bliver stående, til den danske tekst i samme felt ændres. Kan en tekst ikke oversættes, gemmes den danske, og feltet står i `venter`, til admin trykker på Oversæt igen.

Fotos i høj opløsning ligger i `foto/` og kan kun hentes efter login. Begynder filnavnet med varenummeret eller produktets id, hører fotoet til det produkt.

## Domæner

`https://promoseeds.flowers` er hovedadressen (`SITE` i `src/oversaet.js`). Links i mails og canonical/hreflang peger altid dertil. `www.promoseeds.flowers`, `2027.promoseeds.flowers`, `promoseeds.dk` og `www.promoseeds.dk` sendes videre dertil (`src/index.js`). `promoseeds.se` åbner på svensk og `promoseeds.no` på norsk på deres eget domæne.

## Søgning

Søgeknappen i toppen åbner et felt, der søger i browseren (`public/js/soeg.js`). Listen kommer fra `/api/soeg?sprog=` og samler produkterne fra fotoarkivet (også nye og rettede) med siderne i `src/soegning.js`, som bygges af `npm run build:sider`. Kun det, der står på de åbne sider, er med.

## Design din frøpose

Menupunktet og `/forhandler/design/` ses kun af admin (`src/design.js`, markøren `<!--nye:kunadmin-->` i menuen). Et projekt får et tilfældigt lot nr. `MG-XXXXX` og redigeres på `/design/MG-XXXXX/`. En kunde, som designet er sendt til, logger ind på `/design/` med e-mail og lot nr. og kan kun se sit eget design. Efter 10 forkerte forsøg er projektet låst i 15 minutter. Designet ligger i `site_designs`, og billederne i R2 under `design/<lot nr.>/`.

- `public/js/design.js`: redigering med mus, finger og taster, gem og advarsler.
- `public/js/design-side.js`: mål, skrifter, frølinje og sort markering. Teksten tegnes som de samme kurver på skærmen og i trykfilen.
- Frøfotos fra arkivet kopieres til designet som `<id>.ark.<type>` sammen med en lille udgave på 700 punkter. Kun admin får den store, så kunden kan ikke hente den, og kundens trykfil skjules.
- `public/js/design-pdf.js`: trykfilen i CMYK med klippehjørner.
- `public/js/design-farve.js`: farveskemaet. `cmyk-skaerm.bin` er lavet ved at tegne et gitter af 9 x 9 x 9 x 9 CMYK-farver med pdf.js.
- `public/js/skrifter/`: skrifterne med deres licenser (OFL).

## TIFF, EPS og store fotos i fotoarkivet

`public/js/tiff.js` læser TIFF i browseren (RGB, CMYK, Lab, grå og palet, 1 til 16 bit, LZW, Deflate og PackBits) og fjerner EXIF, GPS, XMP og IPTC uden at røre billedet. Ved en TIFF gemmes originalen i `foto/`, en lille visning i `lille/` og en JPG på højst 3000 punkter i `stor/`, som hjemmesiden og designværktøjet bruger. EPS gemmes, som den er, og viser kun det lille TIFF-billede, filen eventuelt har med. Filer over 50 MB sendes i dele (R2 multipart), højst 500 MB.
