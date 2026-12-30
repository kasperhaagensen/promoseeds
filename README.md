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
| `UBIVOX_ACCOUNT` | Kundenavnet fra jeres Ubivox-adresse: `<kundenavn>.clients.ubivox.com` |
| `UBIVOX_API_KEY` | API-nøglen: Ubivox → Konto → Brugere og sikkerhed → API-godkendelse → Ny adgangskode |
| `UBIVOX_API_URL` | Valgfri. Den fulde API-adresse, hvis Ubivox viser en anden end `<kundenavn>.clients.ubivox.com/xmlrpc/` |
| `UBIVOX_USERNAME` | Valgfri. Kun hvis API-brugernavnet er et andet end kundenavnet |

Uden dem gemmes tilmeldinger kun i databasen. Fejl mod Ubivox gemmes i kolonnen `ubivox_error`,
og vellykkede synkroniseringer får tidsstempel i `ubivox_synced_at`.

## Udrulning

Workeren `promoseeds` bygges af Cloudflare fra `main`. Manuelt: `npm install` og `npx wrangler deploy`.

## Mangler

- Rigtige produktfotos i stedet for pladsholderne `[Foto: …]`.
- Links (`href="#"`) skal pege på de rigtige undersider.
