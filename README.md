# Promo Seeds – nyt design

Ny forside til [promoseeds.flowers](https://promoseeds.flowers), kørt som en Cloudflare Worker.

## Struktur

- `public/index.html` – selve forsiden (statisk HTML + inline CSS).
- `src/index.js` – Worker, der serverer siden og modtager tilmeldinger til nyhedsbrevet på `POST /api/newsletter`.
- `wrangler.json` – Cloudflare-konfiguration, inkl. Hyperdrive-binding `HYPERDRIVE` til PlanetScale Postgres-databasen `promoseds`.
- `schema.sql` – tabellen `newsletter_subscribers`. Den oprettes også automatisk ved første tilmelding.

## Ubivox

Tilmeldinger gemmes i databasen og sendes til Ubivox-listen **Nyhedsbrev** (sat i `wrangler.json` under `vars`).
Ubivox sender selv bekræftelsesmailen (double opt-in, `UBIVOX_OPTIN`).

Tilføj disse som **Secret** i Cloudflare (Workers & Pages → promoseeds → Settings → Variables and Secrets):

| Navn | Værdi |
|---|---|
| `UBIVOX_ACCOUNT` | Kontonavnet fra jeres Ubivox-adresse: `<konto>.clients.ubivox.com` |
| `UBIVOX_USERNAME` | API-brugernavn (Ubivox → Konto → Brugere og adgang) |
| `UBIVOX_PASSWORD` | API-adgangskode |

Uden dem gemmes tilmeldinger kun i databasen. Fejl mod Ubivox gemmes i kolonnen `ubivox_error`,
og vellykkede synkroniseringer får tidsstempel i `ubivox_synced_at`.

## Udrulning

Workeren `promoseeds` bygges af Cloudflare fra `main`. Manuelt: `npm install` og `npx wrangler deploy`.

## Mangler

- Rigtige produktfotos i stedet for pladsholderne `[Foto: …]`.
- Links (`href="#"`) skal pege på de rigtige undersider.
