# Promo Seeds – nyt design

Ny forside til [promoseeds.flowers](https://promoseeds.flowers), kørt som en Cloudflare Worker.

## Struktur

- `public/index.html` – selve forsiden (statisk HTML + inline CSS).
- `public/krydderurter/`, `public/groentsager/`, `public/blomster/`, `public/blandinger/`, `public/specialiteter/` – frøtyperne. Ret dem i `scripts/froetyper.json`, og kør `npm run build:sider`. `"skjult": true` tager en sort af siden uden at slette den. Kør den også, når top eller bund ændres i forsiden.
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

`src/auth.js` håndterer login, og siden bag login bygges til `src/sider.js`. `ADMIN_EMAIL` i `wrangler.json` oprettes automatisk som admin uden adgangskode.
Adgangskoden vælges via et link på mail ("Ny bruger eller glemt adgangskode?" på `/forhandler/login/`). Skriv aldrig adgangskoder i koden.
En ny forhandler oprettes i databasen: `insert into site_users (email) values ('navn@firma.dk');`. Links til andre adresser end bekræftede kræver Workers Paid.

## Udrulning

Workeren `promoseeds` bygges af Cloudflare fra `main`. Manuelt: `npm install` og `npx wrangler deploy`.

## Mangler

- Rigtige produktfotos i stedet for pladsholderne `[Foto: …]`.
- Links (`href="#"`) skal pege på de rigtige undersider.
