// Forhandlerlogin. Brugere, sessioner og engangslinks ligger i databasen.
// Kun saltede scrypt-hashes af adgangskoder og SHA-256 af tokens gemmes.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import postgres from "postgres";
import { mail } from "./mails.js";
import { LANGS, langOf, prefix, siteOf } from "./oversaet.js";
import { subscribe } from "./ubivox.js";

const COOKIE = "__Host-session";
const SESSION_HOURS = 12; // længste tid, man kan være logget ind
const IDLE_MINUTES = 15; // log ud efter så lang tid uden aktivitet (samme tal i public/js/aktiv.js)
const MIN_LENGTH = 8; // det samme tal står i felterne i scripts/build-sider.mjs
const ADMIN_LENGTH = 12;
const badPassword = (s) => s.length < MIN_LENGTH || s.length > 200 || !/\p{Lu}/u.test(s) || !/\d/.test(s);
const COST = { N: 16384, r: 8, p: 5 };
let schemaReady = false;

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const derive = (password, salt, { N, r, p }) => new Promise((resolve, reject) =>
  scrypt(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}
const DUMMY = ["scrypt", COST.N, COST.r, COST.p, Buffer.alloc(16).toString("base64"), Buffer.alloc(32).toString("base64")].join("$");
export async function checkPassword(password, stored) {
  // Uden bruger regnes der alligevel, så svartiden ikke afslører, hvem der findes
  const [, N, r, p, salt, key] = (stored || DUMMY).split("$");
  const got = await derive(password, Buffer.from(salt, "base64"), { N: +N, r: +r, p: +p });
  return timingSafeEqual(got, Buffer.from(key, "base64")) && Boolean(stored);
}

export async function withDb(env, run) {
  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, fetch_types: false, connect_timeout: 10 });
  try {
    if (!schemaReady) {
      await sql`create table if not exists site_users (
        id bigserial primary key,
        email text not null unique,
        role text not null default 'forhandler',
        password_hash text,
        failed_logins int not null default 0,
        locked_until timestamptz,
        created_at timestamptz not null default now())`;
      await sql`create table if not exists site_customers (
        id bigserial primary key,
        name text not null,
        vat text,
        phone text,
        address text,
        note text,
        sees_prices boolean not null default false,
        created_at timestamptz not null default now())`;
      await sql`create table if not exists site_sessions (
        token_hash text primary key,
        user_id bigint not null references site_users(id) on delete cascade,
        expires_at timestamptz not null)`;
      await sql`create table if not exists site_password_links (
        token_hash text primary key,
        user_id bigint not null references site_users(id) on delete cascade,
        created_at timestamptz not null default now(),
        expires_at timestamptz not null)`;
      await sql`alter table site_sessions add column if not exists created_at timestamptz not null default now()`;
      for (const col of ["company text", "name text", "phone text", "approved_at timestamptz", "newsletter text", "language text not null default 'da'", "last_login_at timestamptz", "customer_id bigint references site_customers(id) on delete cascade"]) {
        await sql.unsafe(`alter table site_users add column if not exists ${col}`);
      }
      if (env.ADMIN_EMAIL) {
        await sql`insert into site_users (email, role) values (${env.ADMIN_EMAIL.toLowerCase()}, 'admin') on conflict (email) do nothing`;
      }
      schemaReady = true;
    }
    return await run(sql);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

// Bliver på det sprog, brugeren kom fra
export const go = (request, path, headers = {}) =>
  new Response(null, { status: 303, headers: { Location: new URL(prefix(langOf(request)) + path, request.url).toString(), "Cache-Control": "no-store", ...headers } });
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const sessionToken = (request) =>
  (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export const hasSession = (request) => Boolean(sessionToken(request));

// now() i alle opslag sørger for, at Hyperdrive ikke svarer fra sin cache
export async function currentUser(request, env) {
  const token = sessionToken(request);
  if (!token) return null;
  return withDb(env, async (sql) => {
    // Hvert besøg giver 15 minutter mere, dog højst én opdatering i minuttet
    await sql`update site_sessions set expires_at = now() + ${IDLE_MINUTES} * interval '1 minute'
      where token_hash = ${sha256(token)} and expires_at > now() and expires_at < now() + ${IDLE_MINUTES - 1} * interval '1 minute'
      and created_at > now() - ${SESSION_HOURS} * interval '1 hour'`;
    return (await sql`
    select u.id, u.email, u.role, u.name, u.company, (u.role = 'admin' or u.approved_at is not null) as approved,
      (u.role = 'admin' or u.customer_id is null or c.sees_prices) as sees_prices
    from site_sessions s join site_users u on u.id = s.user_id left join site_customers c on c.id = u.customer_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now()
      and s.created_at > now() - ${SESSION_HOURS} * interval '1 hour'`)[0] || null;
  });
}
// Til login. Havde man en session, er den udløbet, og så forklarer siden hvorfor.
export const toLogin = (request) => go(request, `/forhandler/login/${sessionToken(request) ? "?svar=inaktiv" : ""}`, { "Set-Cookie": cookie("", 0) });

async function login(request, env, data) {
  const email = String(data.email || "").trim().toLowerCase().slice(0, 254);
  const password = String(data.password || "");
  if (!email || !password || password.length > 200) return go(request, "/forhandler/login/?svar=forkert");
  return withDb(env, async (sql) => {
    const [user] = await sql`
      select id, password_hash, coalesce(locked_until > now(), false) as locked from site_users where email = ${email} and now() is not null`;
    const ok = await checkPassword(password, user?.password_hash);
    if (user?.locked || !ok) {
      if (user && !user.locked) {
        // 10 forkerte forsøg lukker brugeren i 15 minutter
        await sql`update site_users set
          locked_until = case when failed_logins >= 9 then now() + interval '15 minutes' else locked_until end,
          failed_logins = case when failed_logins >= 9 then 0 else failed_logins + 1 end
          where id = ${user.id}`;
      }
      return go(request, "/forhandler/login/?svar=forkert");
    }
    const token = randomBytes(32).toString("base64url");
    await sql`update site_users set failed_logins = 0, locked_until = null, last_login_at = now() where id = ${user.id}`;
    await sql`delete from site_sessions where expires_at < now()`;
    await sql`insert into site_sessions (token_hash, user_id, expires_at)
      values (${sha256(token)}, ${user.id}, now() + ${IDLE_MINUTES} * interval '1 minute')`;
    return go(request, "/forhandler/", { "Set-Cookie": cookie(token, SESSION_HOURS * 3600) });
  });
}

async function logout(request, env) {
  const token = sessionToken(request);
  if (token) await withDb(env, (sql) => sql`delete from site_sessions where token_hash = ${sha256(token)}`);
  return go(request, "/forhandler/login/?svar=ud", { "Set-Cookie": cookie("", 0) });
}

// Et link til at vælge adgangskode. Brugerens ældre links holder op med at virke.
export async function createLink(sql, userId, hours) {
  const token = randomBytes(32).toString("base64url");
  await sql.begin(async (tx) => {
    await tx`delete from site_password_links where user_id = ${userId}`;
    await tx`insert into site_password_links (token_hash, user_id, expires_at) values (${sha256(token)}, ${userId}, now() + ${hours} * interval '1 hour')`;
  });
  return token;
}

async function sendLink(origin, env, email, lang) {
  await withDb(env, async (sql) => {
    const token = randomBytes(32).toString("base64url");
    // Højst ét link hvert andet minut pr. bruger
    const [user] = await sql`
      insert into site_password_links (token_hash, user_id, expires_at)
      select ${sha256(token)}, u.id, now() + interval '1 hour' from site_users u
      where u.email = ${email} and not exists (
        select 1 from site_password_links l where l.user_id = u.id and l.created_at > now() - interval '2 minutes')
      returning user_id`;
    if (!user) return;
    try {
      await env.EMAIL.send({
        from: { email: env.CONTACT_FROM, name: "Promo Seeds" },
        to: email,
        // Token står efter #, så det ikke kommer med i serverens logge
        ...mail("adgangskode", lang, { link: `${origin}${prefix(lang)}/forhandler/adgangskode/#${token}` }),
      });
    } catch (err) {
      await sql`delete from site_password_links where token_hash = ${sha256(token)}`;
      throw err;
    }
    // Først når mailen er sendt, så en invitation ikke går i stykker, hvis den fejler
    await sql`delete from site_password_links where user_id = ${user.user_id} and token_hash <> ${sha256(token)}`;
  });
}

async function setPassword(request, env, data) {
  const password = String(data.password || "");
  const token = String(data.token || "");
  if (badPassword(password)) return go(request, `/forhandler/adgangskode/?svar=kort#${encodeURIComponent(token)}`);
  if (password !== data.gentag) return go(request, `/forhandler/adgangskode/?svar=forskellig#${encodeURIComponent(token)}`);
  const hash = await hashPassword(password);
  return withDb(env, (sql) => sql.begin(async (tx) => {
    const [boss] = await tx`select 1 from site_password_links l join site_users u on u.id = l.user_id
      where l.token_hash = ${sha256(token)} and u.role = 'admin' and now() is not null`;
    if (boss && password.length < ADMIN_LENGTH) return go(request, `/forhandler/adgangskode/?svar=admin#${encodeURIComponent(token)}`);
    const [link] = await tx`delete from site_password_links where token_hash = ${sha256(token)} and expires_at > now() returning user_id`;
    if (!link) return go(request, "/forhandler/login/?svar=udloebet");
    await tx`update site_users set password_hash = ${hash}, failed_logins = 0, locked_until = null where id = ${link.user_id}`;
    await tx`delete from site_password_links where user_id = ${link.user_id}`;
    await tx`delete from site_sessions where user_id = ${link.user_id}`;
    return go(request, "/forhandler/login/?svar=gemt");
  }));
}

const line = (v, max) => String(v ?? "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim().slice(0, max);
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

// Forhandlere opretter sig selv, men ser intet, før admin har godkendt dem
async function signup(request, env, ctx, data, recordSubscribe) {
  const back = (code) => go(request, `/forhandler/opret/?svar=${code}`);
  const done = () => go(request, "/forhandler/login/?svar=oprettet");
  // Spam-fælde: rigtige brugere udfylder ikke det skjulte felt
  if (data.website) return done();
  const company = line(data.firma, 160), name = line(data.navn, 120), phone = line(data.telefon, 40);
  const email = line(data.email, 255).toLowerCase();
  const password = String(data.password || "");
  if (!company || !name || !email) return back("mangler");
  if (!EMAIL_RE.test(email) || email.length > 254) return back("ugyldig");
  if (badPassword(password)) return back("kort");
  const lang = langOf(request);
  const hash = await hashPassword(password);
  const [user] = await withDb(env, (sql) => sql`
    insert into site_users (email, password_hash, company, name, phone, language)
    values (${email}, ${hash}, ${company}, ${name}, ${phone || null}, ${lang}) on conflict (email) do nothing returning id`);
  // Samme svar, hvis adressen allerede findes. Den gamle bruger ændres ikke.
  if (!user) return done();
  const url = new URL(request.url);
  const consent = `Tilmeldt via forhandleroprettelse på ${url.host} ${new Date().toISOString()} fra IP ${request.headers.get("CF-Connecting-IP") || "ukendt"}`;
  ctx.waitUntil((async () => {
    // En fejl i nyhedsbrevet må ikke stoppe hverken brugeren eller mailen til os
    let news, error = null;
    try {
      const result = await subscribe(env, email, consent);
      news = result === "exists" ? "stod allerede på listen" : result === "active" ? "tilmeldt" : "afventer bekræftelse fra forhandleren";
      if (result === "exists") error = "member_exists";
    } catch (err) {
      error = String(err?.message || err).slice(0, 500);
      news = "tilmelding mislykkedes";
      console.error("dealer newsletter failed", error);
    }
    await Promise.allSettled([
      recordSubscribe(env, email, error, lang),
      withDb(env, (sql) => sql`update site_users set newsletter = ${news} where id = ${user.id}`),
      env.EMAIL.send({
        from: { email: env.CONTACT_FROM, name: "Promo Seeds hjemmeside" },
        to: env.CONTACT_TO,
        replyTo: { email, name },
        subject: `Ny forhandler: ${company}`,
        text: `En forhandler har oprettet sig og venter på din godkendelse.

Virksomhed: ${company}
Navn: ${name}
E-mail: ${email}
Telefon: ${phone || "ikke oplyst"}
Sprog: ${LANGS[lang][0]}
Nyhedsbrev: ${news}

Godkend eller afvis her:
${siteOf(url)}/forhandler/brugere/
`,
      }).catch((err) => console.error("dealer mail failed", err?.code, err?.message)),
    ]);
  })());
  return done();
}

export async function auth(request, env, ctx, recordSubscribe) {
  const url = new URL(request.url);
  const failed = url.pathname === "/api/forhandler/opret" ? "/forhandler/opret/" : "/forhandler/login/";
  try {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
    // Kun formularer på vores egen side må logge ind, ud eller skifte adgangskode
    if (request.headers.get("Origin") !== url.origin) return new Response("Forbidden", { status: 403 });
    // Siderne bag login melder, når der er aktivitet
    if (url.pathname === "/api/aktiv") return new Response(null, { status: (await currentUser(request, env)) ? 204 : 401, headers: { "Cache-Control": "no-store" } });
    const ip = request.headers.get("CF-Connecting-IP") || "ukendt";
    if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: ip })).success) return go(request, `${failed}?svar=vent`);
    if (url.pathname === "/api/logud") return await logout(request, env);

    const data = Object.fromEntries(await request.formData());
    if (url.pathname === "/api/forhandler/opret") return await signup(request, env, ctx, data, recordSubscribe);
    if (url.pathname === "/api/login") return await login(request, env, data);
    if (url.pathname === "/api/adgangskode") return await setPassword(request, env, data);
    if (url.pathname === "/api/adgangskode/link") {
      const email = String(data.email || "").trim().toLowerCase().slice(0, 254);
      // Samme svar, uanset om brugeren findes
      ctx.waitUntil(sendLink(siteOf(url), env, email, langOf(request)).catch((err) => console.error("password link failed", err?.code, err?.message)));
      return go(request, "/forhandler/login/?svar=sendt");
    }
    return new Response("Not Found", { status: 404 });
  } catch (err) {
    console.error("auth failed", url.pathname, err?.code, err?.message);
    return go(request, `${failed}?svar=fejl`);
  }
}
