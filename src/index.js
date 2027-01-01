import postgres from "postgres";
import { status, subscribe, unsubscribe, ubivoxConfigured } from "./ubivox.js";
import { contact } from "./contact.js";
import { auth } from "./auth.js";
import { dealer } from "./forhandler.js";
import { design } from "./design.js";
import { publicPage, searchList } from "./produkter.js";
import { OURS, SITE, langOf, prefix } from "./oversaet.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let schemaReady = false;

// Koderne oversættes til tekst i public/index.html
function reply(request, status, code) {
  const wantsJson = (request.headers.get("Accept") || "").includes("application/json");
  if (wantsJson) return Response.json({ ok: status < 300, code }, { status });
  // Uden JavaScript: send brugeren tilbage til forsiden med en besked
  const back = new URL(`${prefix(langOf(request))}/`, request.url);
  back.searchParams.set("nyhedsbrev", code);
  back.hash = "nyhedsbrev";
  return Response.redirect(back.toString(), 303);
}

async function ensureSchema(sql) {
  if (schemaReady) return;
  await sql`
    create table if not exists newsletter_subscribers (
      id bigserial primary key,
      email text not null unique,
      language text not null default 'da',
      created_at timestamptz not null default now()
    )`;
  await sql`alter table newsletter_subscribers add column if not exists ubivox_synced_at timestamptz`;
  await sql`alter table newsletter_subscribers add column if not exists ubivox_error text`;
  await sql`alter table newsletter_subscribers add column if not exists unsubscribed_at timestamptz`;
  schemaReady = true;
}

// Databasen er kun en kopi. Ubivox bestemmer, hvem der er tilmeldt,
// så en databasefejl må ikke stoppe en til- eller afmelding.
async function record(env, write) {
  let sql;
  try {
    sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, fetch_types: false, connect_timeout: 10 });
    await ensureSchema(sql);
    await write(sql);
  } catch (err) {
    console.error("newsletter database write failed", err);
  } finally {
    await sql?.end({ timeout: 5 }).catch(() => {});
  }
}

const recordSubscribe = (env, email, error, lang) => record(env, (sql) => sql`
  insert into newsletter_subscribers (email, language, ubivox_synced_at, ubivox_error)
  values (${email}, ${lang}, ${error ? null : new Date().toISOString()}, ${error})
  on conflict (email) do update set
    ubivox_synced_at = coalesce(excluded.ubivox_synced_at, newsletter_subscribers.ubivox_synced_at),
    ubivox_error = excluded.ubivox_error,
    unsubscribed_at = case when excluded.ubivox_error is null then null
                           else newsletter_subscribers.unsubscribed_at end`);

const recordUnsubscribe = (env, email) => record(env, (sql) => sql`
  update newsletter_subscribers set unsubscribed_at = now() where email = ${email}`);

async function newsletter(request, env, ctx) {
  let data;
  try {
    data = (request.headers.get("Content-Type") || "").includes("application/json")
      ? await request.json()
      : Object.fromEntries(await request.formData());
  } catch {
    return reply(request, 400, "fejl");
  }
  const email = String(data?.email || "").trim().toLowerCase();
  const leaving = data?.intent === "afmeld";

  // Spam-fælde: rigtige brugere udfylder ikke det skjulte felt
  if (data?.website) return reply(request, 200, leaving ? "afmeldt" : "bekraeft");
  if (!EMAIL_RE.test(email) || email.length > 254) return reply(request, 400, "ugyldig");

  const ip = request.headers.get("CF-Connecting-IP") || "ukendt";
  if (env.NEWSLETTER_LIMIT) {
    const { success } = await env.NEWSLETTER_LIMIT.limit({ key: ip });
    if (!success) return reply(request, 429, "vent");
  }

  try {
    if (!ubivoxConfigured(env)) throw new Error("UBIVOX_API_KEY eller UBIVOX_PASSWORD mangler");
    if (leaving) {
      await unsubscribe(env, email);
      ctx.waitUntil(recordUnsubscribe(env, email));
      // Samme svar, uanset om adressen stod på listen, så man ikke kan slå andre op
      return reply(request, 200, "afmeldt");
    }
    const consent = `Tilmeldt via formular på ${new URL(request.url).host} ${new Date().toISOString()} fra IP ${ip}`;
    const result = await subscribe(env, email, consent);
    ctx.waitUntil(recordSubscribe(env, email, result === "exists" ? "member_exists" : null, langOf(request)));
    // "exists" får samme svar som en ny tilmelding af samme grund
    return reply(request, 200, result === "active" ? "tilmeldt" : "bekraeft");
  } catch (err) {
    console.error(`newsletter ${leaving ? "unsubscribe" : "subscribe"} failed`, err);
    if (!leaving) ctx.waitUntil(recordSubscribe(env, email, String(err.message).slice(0, 500), langOf(request)));
    return reply(request, 502, "fejl");
  }
}

// promoseeds.flowers er hovedadressen. De andre adresser sendes dertil, og et link til at vælge adgangskode virker stadig, fordi browseren tager #… med.
// promoseeds.se og promoseeds.no bliver på deres eget domæne. Formularer på en gammel adresse må ikke flyttes, for så går indholdet tabt.
const MOVED = new Set(["www.promoseeds.flowers", "2027.promoseeds.flowers", "promoseeds.dk", "www.promoseeds.dk"]);
function main(request, url) {
  if (!["GET", "HEAD"].includes(request.method) || url.pathname.startsWith("/api/") || !OURS.test(url.hostname)) return null;
  const origin = MOVED.has(url.hostname) ? SITE : `https://${url.host}`;
  return origin === url.origin ? null : new Response(null, { status: 301, headers: { Location: origin + url.pathname + url.search, "Cache-Control": "max-age=3600" } });
}

// promoseeds.se åbner på svensk og promoseeds.no på norsk
const HOME = { "promoseeds.se": "/sv/", "promoseeds.no": "/no/" };

// Kommer man fra en side på samme domæne, har man selv valgt dansk, og så bliver man på den danske forside
function home(request, url) {
  const path = HOME[url.hostname.replace(/^www\./, "")];
  if (!path || url.pathname !== "/" || !["GET", "HEAD"].includes(request.method)) return null;
  let from = "";
  try { from = new URL(request.headers.get("Referer")).host; } catch {}
  if (from === url.host) return null;
  return new Response(null, { status: 302, headers: { Location: path + url.search, "Cache-Control": "no-store", Vary: "Referer" } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const moved = main(request, url) || home(request, url);
    if (moved) return moved;
    if (url.pathname === "/api/newsletter/status" && request.method === "GET") {
      const ip = request.headers.get("CF-Connecting-IP") || "ukendt";
      if (env.NEWSLETTER_LIMIT && !(await env.NEWSLETTER_LIMIT.limit({ key: `status:${ip}` })).success) {
        return new Response("Too Many Requests", { status: 429 });
      }
      return Response.json(await status(env), { headers: { "Cache-Control": "no-store" } });
    }
    if (/^\/api\/(login|logud|aktiv|adgangskode(\/link)?|forhandler\/opret)$/.test(url.pathname)) {
      return auth(request, env, ctx, recordSubscribe);
    }
    if (/^\/(api\/)?design(\/|$)|^\/((no|sv|fi|en)\/)?forhandler\/design(\/|$)/.test(url.pathname)) {
      const plain = url.pathname.replace(/^\/(no|sv|fi|en)(?=\/)/, "");
      return plain === url.pathname ? design(request, env) : Response.redirect(new URL(plain, url), 302);
    }
    // De åbne sider: login, opret og vælg adgangskode
    if (/^\/((no|sv|fi|en)\/)?forhandler\/(login|opret|adgangskode)\/$/.test(url.pathname)) return publicPage(request, env, url);
    if (/^\/((no|sv|fi|en)\/)?forhandler(\/|$)|^\/(api\/(arkiv|brugere|kunder|varer|ai)(\/|$))/.test(url.pathname)) return dealer(request, env);
    if (url.pathname === "/api/soeg") {
      if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
      return Response.json(await searchList(env, langOf(request)), { headers: { "Cache-Control": "public, max-age=60" } });
    }
    if (url.pathname === "/api/kontakt") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return contact(request, env);
    }
    if (url.pathname === "/api/newsletter") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return newsletter(request, env, ctx);
    }
    return publicPage(request, env, url);
  },
};
