# Promo Seeds – nyt design

Ny forside til [promoseeds.flowers](https://promoseeds.flowers), kørt som en Cloudflare Worker.

## Struktur

- `public/index.html` – selve forsiden (statisk HTML + inline CSS).
- `src/index.js` – Worker, der serverer siden og modtager tilmeldinger til nyhedsbrevet på `POST /api/newsletter`.
- `wrangler.json` – Cloudflare-konfiguration, inkl. Hyperdrive-binding `HYPERDRIVE` til PlanetScale Postgres-databasen `promoseds`.
- `schema.sql` – tabellen `newsletter_subscribers`. Den oprettes også automatisk ved første tilmelding.

## Udrulning

Workeren `promoseeds` bygges af Cloudflare fra `main`. Manuelt: `npm install` og `npx wrangler deploy`.

## Mangler

- Rigtige produktfotos i stedet for pladsholderne `[Foto: …]`.
- Links (`href="#"`) skal pege på de rigtige undersider.
