// Siderne bag forhandlerlogin. Priser og fotos ligger i den private R2-bøtte (binding ARKIV), aldrig i public/ eller i koden.
import { currentUser, go, toLogin, withDb } from "./auth.js";
import { adopt, changeCustomer, customer, customerPreviews, customers } from "./kunder.js";
import { archive, changeProduct, menu, productPreviews, storeWebPhoto } from "./produkter.js";
import { esc } from "./kort.js";
import { PER_DAY, extend } from "./forlaeng.js";
import { mail } from "./mails.js";
import { SCRIPTS, ordbog } from "./ordbog.js";
import { currency, langOf, prefix, siteOf, switcher, translateHtml } from "./oversaet.js";
import { ramme } from "./sider.js";

export { esc };
export const HEADERS = { "Cache-Control": "private, no-store", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" };
const PRICES = "data/priser.json";
const CATALOGUE = "data/katalog.pdf";
const PHOTO = /^[a-z0-9-]{1,80}\.(jpg|png|webp|tif|eps)$/;
const MIME = { tif: "image/tiff", eps: "application/postscript", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const MAX_BYTES = 95 * 1024 * 1024;
// Større fotos sendes i dele på 50 MB, højst 500 MB i alt
const PART = 50 * 1024 * 1024, PARTS = 10;

const TABS = [["/forhandler/", "Forside"], ["/forhandler/priser/", "Priser 2027"], ["/forhandler/test-din-grafik/", "Test din grafik"], ["/forhandler/fotoarkiv/", "Fotoarkiv"]];
const ADMIN_TABS = [["/forhandler/kunder/", "Kundeliste"], ["/forhandler/brugere/", "Nye forhandlere"], ["/forhandler/filer/", "Læg filer op"], ["/forhandler/design/", "Design din frøpose"]];
const LOGOUT = `<form action="/api/logud" method="post"><button type="submit">Log ud</button></form>`;

const scriptWords = (words, name) => Object.fromEntries(SCRIPTS[name].filter((k) => words[k] && words[k] !== "=").map((k) => [k, words[k]]));
// Siderne skrives på dansk og oversættes til sidst i dealer()
class Page {
  constructor(html, init) { Object.assign(this, init, { html }); }
  async response(env, lang, admin = this.admin) {
    let html = this.single ? this.html.replace(/<!--sprog-->[\s\S]*?<!--\/sprog-->/, "") : switcher(this.html, this.path, lang);
    const words = lang === "da" ? null : { ...ordbog[lang], ...this.words?.[lang] };
    // Grafiktesten og upload kører i browseren og får deres oversættelser med
    if (words && this.script) html = html.replace('<script type="module"', () => `<script type="application/json" id="ordbog">${JSON.stringify(scriptWords(words, this.script)).replace(/</g, "\\u003c")}</script>\n<script type="module"`);
    return new Response(await menu(words ? translateHtml(html, lang, words) : currency(html, "da"), env, lang, admin), { status: this.status, headers: this.headers });
  }
}
export function page(user, path, title, intro, body, { status = 200, words, script, single, nav } = {}) {
  const tabs = !user.approved ? [] : user.role === "admin" ? [...TABS, ...ADMIN_TABS] : TABS.filter(([href]) => user.sees_prices || href !== "/forhandler/priser/");
  // nav: sider uden forhandlerlogin har deres egen række øverst og bliver ikke logget ud efter 15 minutter
  const content = `${nav !== undefined ? (nav && `<nav class="faner" aria-label="Design">${nav}</nav>`) : `<nav class="faner" aria-label="Forhandler">${tabs.map(([href, name]) => `<a href="${href}"${href === path || (/\/(kunder|fotoarkiv)\/$/.test(href) && path.startsWith(href)) || (href === "/forhandler/design/" && path.startsWith("/design/")) ? ' aria-current="page"' : ""}>${name}</a>`).join("")}${LOGOUT}</nav>`}
<h1 style="font-family: 'Bricolage Grotesque', sans-serif; font-weight: 800; font-size: clamp(36px, 5.4vw, 60px); line-height: 1.0; letter-spacing: -0.035em; margin: 0 0 16px">${esc(title)}</h1>
<p style="font-size: 20px; max-width: 700px; margin: 0 0 32px; color: #3A4D40">${intro}</p>
${body}${nav === undefined ? `
<script type="module" src="/js/aktiv.js"></script>` : ""}`;
  const html = ramme.replace("%%TITEL%%", () => `${esc(title)} – Promo Seeds`).replace("%%INDHOLD%%", () => content);
  return new Page(html, { path, words, script, single, admin: user.role === "admin", status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}

const card = (href, title, text) => `<a class="kort" href="${href}" style="text-decoration: none"><h3>${title}</h3><p style="margin: 0; color: #3A4D40">${text}</p></a>`;
const front = (user) => page(user, "/forhandler/", "Velkommen", `Du er logget ind som <strong>${esc(user.email)}</strong>`, `<div class="gitter">
${user.sees_prices ? card("/forhandler/priser/", "Priser 2027", "Forhandlerpriser på frøposer og frøgaver.") : ""}
${card("/forhandler/test-din-grafik/", "Test din grafik", "Se, om jeres trykfil overholder vores krav, sæt klippehjørner på, og saml forside og bagside. Betaudgave.")}
${card("/forhandler/fotoarkiv/", "Fotoarkiv", "Se produkternes tekster, og hent fotos i høj opløsning til eget brug.")}
</div>`);

// Prisdata: { intro, sektioner: [{ titel, tekst, tabeller: [{ titel, tekst, kolonner, raekker }] }] }
const table = (t) => `<div class="kort"><h3>${esc(t.titel)}</h3>${t.tekst ? `<p style="margin: 0 0 12px; font-size: 15px; color: #3A4D40">${esc(t.tekst)}</p>` : ""}
<table class="tal"><thead><tr>${t.kolonner.map((k) => `<th scope="col">${esc(k)}</th>`).join("")}</tr></thead>
<tbody>${t.raekker.map((r) => `<tr>${r.map((c, i) => `<td${i === r.length - 1 && r.length < t.kolonner.length ? ` colspan="${t.kolonner.length - r.length + 1}"` : ""}>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const noPrices = (user) => page(user, "/forhandler/priser/", "Priser 2027", "Priserne er ikke lagt op endnu.", user.role === "admin" ? `<a class="knap" href="/forhandler/filer/">Læg priserne op</a>` : "");
async function prices(user, env, lang) {
  const file = await env.ARKIV.get(PRICES);
  if (!file) return noPrices(user);
  const data = JSON.parse(await file.text());
  const pdf = await env.ARKIV.head(CATALOGUE);
  // Kroner vises kun på dansk. Prisfilen har selv oversættelserne til sine tekster.
  if (lang !== "da") for (const t of data.sektioner.flatMap((s) => s.tabeller || [])) {
    const kr = t.kolonner.indexOf("DKK");
    if (kr < 0) continue;
    t.raekker = t.raekker.map((r) => (r.length === t.kolonner.length ? r.filter((_, i) => i !== kr) : r));
    t.kolonner = t.kolonner.filter((_, i) => i !== kr);
  }
  return page(user, "/forhandler/priser/", "Priser 2027", esc(data.intro), (pdf ? `<p style="margin: 0"><a class="knap" href="/forhandler/priser/katalog.pdf" download>Hent prislisten som PDF</a> <span style="margin-left: 8px">${mb(pdf.size)}</span></p>` : "") + data.sektioner.map((s) => `<section><h2>${esc(s.titel)}</h2>
${(s.tekst ? [].concat(s.tekst) : []).map((t) => `<p style="margin: 0 0 14px; max-width: 760px; color: #3A4D40">${esc(t)}</p>`).join("")}
<div class="gitter" style="margin-top: 20px">${(s.tabeller || []).map(table).join("\n")}</div></section>`).join("\n"), { words: data.oversaettelser });
}
const text = (v) => typeof v === "string";
const validPrices = (d) => d && text(d.intro) && Array.isArray(d.sektioner) && d.sektioner.every((s) => text(s.titel) && (s.tabeller || []).every((t) =>
  text(t.titel) && Array.isArray(t.kolonner) && Array.isArray(t.raekker) && t.raekker.every((r) => Array.isArray(r) && r.length <= t.kolonner.length)));

export async function photos(env) {
  const list = [];
  let cursor;
  do {
    const part = await env.ARKIV.list({ prefix: "foto/", cursor, include: ["customMetadata"] });
    for (const o of part.objects) {
      const m = o.customMetadata || {};
      const dec = (v) => { try { return decodeURIComponent(v || ""); } catch { return ""; } };
      list.push({ id: o.key.slice(5), name: dec(m.navn) || o.key.slice(5), group: dec(m.gruppe) || "Fotos", type: o.key.split(".").pop(), blind: m.blind === "1", w: +m.b || 0, h: +m.h || 0, size: o.size });
    }
    cursor = part.truncated ? part.cursor : undefined;
  } while (cursor);
  return list.sort((a, b) => a.group.localeCompare(b.group, "da") || a.name.localeCompare(b.name, "da"));
}
export const mb = (n) => `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;
async function catalogue(env) {
  const file = await env.ARKIV.get(CATALOGUE);
  if (!file) return new Response("Not Found", { status: 404, headers: HEADERS });
  return new Response(file.body, { headers: { ...HEADERS, "Content-Type": "application/pdf", "Content-Length": String(file.size), "Content-Disposition": 'attachment; filename="promoseeds-forhandlerpriser-2027.pdf"' } });
}
// small: den lille visning. large: udgaven i JPG af en TIFF.
async function photo(env, id, small, large) {
  if (!PHOTO.test(id)) return new Response("Not Found", { status: 404, headers: HEADERS });
  const file = await env.ARKIV.get(`${small ? "lille" : large ? "stor" : "foto"}/${id}`);
  if (!file) return new Response("Not Found", { status: 404, headers: HEADERS });
  const headers = { ...HEADERS, "Content-Type": small || large ? "image/jpeg" : MIME[id.split(".").pop()], "Content-Length": String(file.size) };
  if (!small && !large) headers["Content-Disposition"] = `attachment; filename="promoseeds-${id}"`;
  return new Response(file.body, { headers });
}

const NOTES = {
  godkendt: "Forhandleren er godkendt og har fået en mail om det.",
  udenmail: "Forhandleren er godkendt, men mailen til forhandleren kunne ikke sendes. Skriv selv til dem, at de kan logge ind.",
  slettet: "Brugeren er slettet.",
};
async function users(user, env, url) {
  const [rows, customers] = await withDb(env, async (sql) => [await sql`
    select id, email, company, name, phone, newsletter,
      to_char(created_at at time zone 'Europe/Copenhagen', 'DD.MM.YYYY HH24:MI') as created
    from site_users where role <> 'admin' and approved_at is null and now() is not null order by created_at desc`,
  await sql`select id, name from site_customers where now() is not null order by lower(name), id`]);
  const note = Object.hasOwn(NOTES, url.searchParams.get("svar")) ? NOTES[url.searchParams.get("svar")] : "";
  return usersPage(user, rows, note, customers);
}
function usersPage(user, rows, note, customers = []) {
  const button = (id, action, label, cls, extra = "") => `<form action="/api/brugere" method="post"><input type="hidden" name="id" value="${id}"><input type="hidden" name="handling" value="${action}">${extra}<button class="${cls}" type="submit">${label}</button></form>`;
  const pick = `<label style="display: block; font-weight: 600; margin-bottom: 14px">Kunde<select name="kunde" style="display: block; width: 100%; box-sizing: border-box; font: inherit; font-weight: 400; padding: 10px 12px; margin-top: 6px; border: 1.5px solid #7C8F80; border-radius: 14px; background: #FFFFFF; color: #14251B"><option value="">Opret som ny kunde</option>${customers.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>`;
  const item = (r) => `<div class="kort"><h3>${esc(r.company)}</h3><p style="margin: 0 0 14px; color: #3A4D40; overflow-wrap: anywhere">${esc(r.name)}<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>${r.phone ? `<br>${esc(r.phone)}` : ""}<br>Oprettet ${r.created}${r.newsletter ? `<br><span>Nyhedsbrev:</span> <span>${esc(r.newsletter)}</span>` : ""}</p>
${button(r.id, "godkend", "Godkend", "knap", pick)}<details style="margin-top: 10px"><summary style="cursor: pointer; font-weight: 600">Afvis</summary>${button(r.id, "slet", "Ja, slet brugeren", "let")}</details></div>`;
  return page(user, "/forhandler/brugere/", "Nye forhandlere", `Nye forhandlere opretter sig på <a href="/forhandler/opret/">siden Bliv forhandler</a>. De ser først priserne, når du har godkendt dem.`,
    `${note ? `<p class="svar" role="status">${note}</p>` : ""}<h2 style="margin-top: 0">Venter på godkendelse</h2>${rows.length ? `<div class="gitter" style="margin-top: 20px">${rows.map(item).join("")}</div>` : `<p style="margin: 0">Ingen venter lige nu.</p>`}<p style="margin: 28px 0 0"><a href="/forhandler/kunder/" style="font-weight: 600">Godkendte forhandlere står i kundelisten</a></p>`);
}
async function changeUser(request, env, url) {
  const data = Object.fromEntries(await request.formData());
  const id = String(data.id || "");
  const back = (code) => go(request, `/forhandler/brugere/${code ? `?svar=${code}` : ""}`);
  if (!/^\d{1,18}$/.test(id)) return back();
  if (data.handling === "slet") {
    const gone = await withDb(env, (sql) => sql`delete from site_users where id = ${id} and role <> 'admin' and approved_at is null returning id`);
    return back(gone.length ? "slettet" : "");
  }
  if (data.handling !== "godkend") return back();
  const [r] = await withDb(env, (sql) => sql`update site_users set approved_at = now() where id = ${id} and role <> 'admin' and approved_at is null returning email, name, language`);
  if (!r) return back();
  await withDb(env, (sql) => adopt(sql, id, /^\d{1,18}$/.test(data.kunde || "") ? data.kunde : null));
  try {
    await env.EMAIL.send({
      from: { email: env.CONTACT_FROM, name: "Promo Seeds" },
      to: r.email,
      replyTo: env.CONTACT_TO,
      ...mail("godkendt", r.language, { navn: r.name, link: `${siteOf(url)}${prefix(r.language)}/forhandler/login/` }),
    });
    return back("godkendt");
  } catch (err) {
    console.error("approval mail failed", err?.code, err?.message);
    return back("udenmail");
  }
}

const upload = (user, list) => page(user, "/forhandler/filer/", "Læg filer op", "Her lægger du priser og fotos ind bag login. Kun godkendte forhandlere kan se dem.", `<div class="kort" style="max-width: 720px">
<h3>Vælg filer</h3>
<p style="margin: 0 0 16px; color: #3A4D40">Fotos skal være JPG, PNG, WebP, TIFF eller EPS, højst 500 MB. Prisfilen er en JSON-fil, og en PDF bliver til prislisten, som forhandlerne kan hente på prissiden. Du kan også vælge en ZIP-fil med det hele i. Et foto med samme filnavn erstatter det gamle.</p>
<p style="margin: 0 0 16px; color: #3A4D40">Begynder filnavnet med varenummeret, for eksempel B10080, lægger fotoet sig ved det produkt i fotoarkivet. Du kan også lægge fotos op direkte på <a href="/forhandler/fotoarkiv/">produktet i fotoarkivet</a>.</p>
<p style="margin: 0 0 16px"><label style="font-weight: 600">Gruppe til fotos<br><input id="gruppe" value="Fotos" maxlength="60" style="font: inherit; padding: 11px 14px; border: 1.5px solid #7C8F80; border-radius: 14px; margin-top: 6px; max-width: 100%; box-sizing: border-box"></label></p>
<p style="margin: 0 0 8px; font-weight: 600">Træk filer herover, eller vælg dem her</p><input id="filer" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,.eps,.json,.pdf,.zip" aria-label="Vælg filer" style="font: inherit; max-width: 100%">
<ul id="log" role="status" style="margin: 18px 0 0; padding-left: 20px"></ul></div>
<h2>Fotos i arkivet</h2>${list.length ? `<ul style="list-style: none; margin: 0; padding: 0; max-width: 720px">${list.map((p) => `<li class="kort" style="padding: 12px 18px; margin-bottom: 10px; border-radius: 18px; display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center">${p.blind ? `<strong style="width: 64px">${p.type.toUpperCase()}</strong>` : `<img src="/forhandler/foto/lille/${p.id}" alt="" loading="lazy" style="width: 64px; height: 48px; object-fit: cover; border-radius: 8px">`}<span style="flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere">${esc(p.name)}<br><small><span>${esc(p.group)}</span> · ${p.w ? `<span>${p.w} x ${p.h} pixels</span> · ` : ""}<span>${mb(p.size)}</span></small></span><details><summary style="cursor: pointer; font-weight: 600">Slet</summary><form action="/api/arkiv/slet" method="post"><input type="hidden" name="id" value="${p.id}"><button class="let" type="submit">Ja, slet fotoet</button></form></details></li>`).join("")}</ul>` : "<p>Ingen endnu.</p>"}
<script type="module" src="/js/filer.js"></script>`, { script: "filer" });

async function store(request, env, url) {
  const answer = (status, error) => Response.json({ ok: status < 300, error }, { status, headers: HEADERS });
  const size = Number(request.headers.get("Content-Length"));
  if (!request.body || !size) return answer(400, "Filen er tom");
  if (size > MAX_BYTES) return answer(413, "Filen er større end 95 MB");
  if (url.pathname === "/api/arkiv/priser") {
    if (size > 500000) return answer(413, "Prisfilen er for stor");
    const raw = await request.text();
    try {
      if (!validPrices(JSON.parse(raw))) return answer(400, "Prisfilen har ikke det rigtige indhold");
    } catch {
      return answer(400, "Prisfilen kan ikke læses");
    }
    await env.ARKIV.put(PRICES, raw, { httpMetadata: { contentType: "application/json" } });
    return answer(200);
  }
  if (url.pathname === "/api/arkiv/katalog") {
    await env.ARKIV.put(CATALOGUE, request.body, { httpMetadata: { contentType: "application/pdf" } });
    return answer(200);
  }
  const web = url.pathname.match(/^\/api\/arkiv\/vare\/([a-z0-9-]{1,80})$/)?.[1];
  if (web) return storeWebPhoto(request, env, url, web, answer);
  const [, kind, id] = url.pathname.match(/^\/api\/arkiv\/(foto|lille|stor|del)\/([^/]+)$/) || [];
  if (!kind || !PHOTO.test(id)) return answer(400, "Filnavnet kan ikke bruges");
  if (kind === "del") {
    const n = Number(url.searchParams.get("nr"));
    if (!Number.isInteger(n) || n < 1 || n > PARTS || size > PART) return answer(413, "Filen er større end 500 MB");
    const part = await env.ARKIV.resumeMultipartUpload(`foto/${id}`, url.searchParams.get("upload") || "").uploadPart(n, request.body);
    return Response.json(part, { headers: HEADERS });
  }
  await env.ARKIV.put(`${kind}/${id}`, request.body, kind === "foto" ? about(url, id) : { httpMetadata: { contentType: "image/jpeg" } });
  return answer(200);
}
// blind: filen kan ikke vises i browseren, f.eks. en EPS uden et lille billede i
function about(url, id) {
  const meta = (k, max) => encodeURIComponent((url.searchParams.get(k) || "").slice(0, max));
  return { httpMetadata: { contentType: MIME[id.split(".").pop()] }, customMetadata: { navn: meta("navn", 120), gruppe: meta("gruppe", 60), b: meta("b", 6), h: meta("h", 6), ...(meta("blind", 1) ? { blind: "1" } : {}) } };
}
// En stor fil: start, send delene med PUT, og saml dem til sidst
async function largeFile(request, env, url, id) {
  const say = (status, body) => Response.json(body, { status, headers: HEADERS }), upload = url.searchParams.get("upload");
  if (!PHOTO.test(id)) return say(400, { error: "Filnavnet kan ikke bruges" });
  if (!upload) return say(200, { upload: (await env.ARKIV.createMultipartUpload(`foto/${id}`, about(url, id))).uploadId });
  const job = env.ARKIV.resumeMultipartUpload(`foto/${id}`, upload), { parts } = await request.json().catch(() => ({}));
  if (!parts) { await job.abort(); return say(200, {}); }
  await job.complete(parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })));
  return say(200, {});
}

const artwork = (user) => page(user, "/forhandler/test-din-grafik/", "Test din grafik", "Vælg jeres trykfil som PDF, så ser I med det samme, om den overholder vores krav. Filen bliver på jeres egen computer og sendes ikke til os.", `<style>
#zone{border:2px dashed #7C8F80;border-radius:24px;padding:34px 24px;text-align:center;background:#FFFFFF}#zone.over{background:#DCE6D6}
#resultat{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:24px;margin-top:28px;align-items:start}@media(max-width:820px){#resultat{grid-template-columns:minmax(0,1fr)}}
.punkter{list-style:none;margin:0;padding:0}.punkter li{border-top:1px solid #DCE6D6;padding:14px 0}.punkter strong{display:block}.punkter p{margin:2px 0 0;font-size:16px;color:#3A4D40}
.maerke{display:inline-block;font-size:13px;font-weight:600;padding:2px 10px;border-radius:999px;margin-bottom:4px;background:#DCE6D6;color:#2F5A3E}.maerke.fejl{background:#B3401A;color:#FFFFFF}.maerke.tjek{background:#F6E3B0;color:#5A4300}
.beta{display:inline-block;background:#E07A1F;color:#14251B;font-weight:700;font-size:14px;padding:2px 12px;border-radius:999px;margin-right:8px}
.klar{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:28px;align-items:start}@media(max-width:820px){.klar{grid-template-columns:minmax(0,1fr)}}
#klar{margin-top:28px}#klar [hidden],#tilret[hidden]{display:none}@media(min-width:821px){.klar>div:first-child{position:sticky;top:20px}}#klar h2{margin-top:0}#klar fieldset{border:none;border-top:1px solid #DCE6D6;margin:0;padding:14px 0;min-width:0}#klar legend{float:left;width:100%;font-weight:600;padding:0;margin-bottom:6px}#klar legend+*{clear:both}
#klar input[type=text],#klar input[type=number],#klar select{font:inherit;padding:8px 12px;border:1.5px solid #7C8F80;border-radius:12px;background:#FFFFFF;color:#14251B;box-sizing:border-box;width:100%}
.par{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,130px),1fr));gap:10px}.valg{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}.filnavn{display:block;overflow-wrap:anywhere;font-size:15px;color:#3A4D40;margin-bottom:8px}
.lille{border:1.5px solid #14251B;background:#FFFFFF;color:#14251B;border-radius:999px;font:inherit;font-weight:600;font-size:15px;padding:7px 14px;cursor:pointer;display:inline-block;position:relative}.lille[aria-pressed=true]{background:#14251B;color:#FFFFFF}.lille input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer;font-size:0}.lille:focus-within{outline:3px solid #1565C0;outline-offset:2px}
.bagfarve{margin-top:14px}.bagfarve strong{display:block;margin-bottom:6px}.proeve{width:36px;height:36px;border-radius:50%;border:1.5px solid #14251B}.cmyk{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:10px;max-width:320px}#klar .cmyk input{padding:8px 6px}
.kryds{display:flex;gap:10px;align-items:flex-start;margin:8px 0}.kryds input{width:20px;height:20px;flex:none;margin:2px 0 0}.note{font-size:15px;color:#3A4D40;margin:8px 0 0}
#ark{display:block;margin:0 auto;max-width:100%;max-height:72vh;touch-action:none;cursor:move;border:1px solid #DCE6D6}
#billede{width:100%;height:auto;display:block;background:#FFFFFF;border:1px solid #DCE6D6}</style>
<p class="svar"><span class="beta">Beta</span><span>Design check er i betaudgave. Brug den som en hjælp, og tjek altid selv filen, før I sender den til os.</span></p>
<div id="zone"><p style="margin: 0 0 6px; font-weight: 600">Træk jeres PDF herover, eller vælg den her</p><p style="margin: 0 0 14px">Har I forside og bagside i hver sin fil, så vælg begge på én gang. Så sætter vi dem sammen.</p><input id="fil" type="file" multiple accept=".pdf,.ai,application/pdf" aria-label="Vælg PDF" style="font: inherit; max-width: 100%"></div>
<p id="status" role="status" style="margin: 18px 0 0; font-weight: 600"></p>
<p id="hentet" hidden style="margin: 14px 0 0"><a id="hent" class="knap" href="/forhandler/test-din-grafik/">Hent den færdige PDF</a></p>
<div id="resultat" hidden><div class="kort"><h3 id="dom"></h3><ul class="punkter" id="punkter"></ul></div><div class="kort"><h3>Jeres fil</h3><canvas id="billede" role="img" aria-label="Forhåndsvisning af trykfilen med hjælpelinjer"></canvas><p style="margin: 12px 0 0; font-size: 15px; color: #3A4D40">Blå streg: her skæres og foldes. Orange streg: tryk skal være inden for den, og baggrunden skal gå helt ud til den foroven og forneden. Rød ramme: billede med for lav opløsning.</p></div></div>
<p style="margin: 20px 0 0"><button id="tilret" class="lille" type="button" hidden>Tilret filen</button></p>
<section id="klar" class="kort" hidden><h2>Gør filen klar</h2><p id="hvorfor" style="max-width: 760px"></p>
<div class="klar"><div><canvas id="ark" tabindex="0" role="img" aria-label="Arket med klippehjørner. Flyt med mus, finger eller piletaster."></canvas><p class="note" id="traek"></p></div>
<div><fieldset><legend>Frøposens størrelse</legend><select id="maal" aria-label="Frøposens størrelse"><option value="0">62,09 x 79 mm</option><option value="1">87,09 x 127 mm</option><option value="2">101,6 x 152,5 mm</option></select></fieldset>
<fieldset><legend>Forsiden</legend><span class="filnavn" id="navn-front"></span><div class="valg"><button class="lille" type="button" id="drej-front">Drej forsiden 180 grader</button><label class="lille"><span>Vælg fil</span><input type="file" id="fil-front" accept=".pdf,.ai,application/pdf" aria-label="Vælg fil til forsiden"></label></div><div class="bagfarve"><strong>Baggrundsfarve</strong><div class="valg"><button class="lille" type="button" id="pipette-front" aria-label="Vælg baggrundsfarve til forsiden fra trykfilen">Vælg farve fra trykfilen</button><span class="proeve" id="proeve-front" hidden></span><button class="lille" type="button" id="ingen-front" aria-label="Fjern baggrundsfarven fra forsiden" hidden>Fjern</button></div><div class="cmyk"><label>C<input type="number" id="c-front" min="0" max="100" step="1" aria-label="C i procent, forsiden"></label><label>M<input type="number" id="m-front" min="0" max="100" step="1" aria-label="M i procent, forsiden"></label><label>Y<input type="number" id="y-front" min="0" max="100" step="1" aria-label="Y i procent, forsiden"></label><label>K<input type="number" id="k-front" min="0" max="100" step="1" aria-label="K i procent, forsiden"></label></div><p class="note" id="farvenote-front" role="status"></p></div></fieldset>
<fieldset><legend>Bagsiden</legend><span class="filnavn" id="navn-back"></span><div class="valg"><button class="lille" type="button" id="drej-back">Drej bagsiden 180 grader</button><label class="lille"><span>Vælg fil</span><input type="file" id="fil-back" accept=".pdf,.ai,application/pdf" aria-label="Vælg fil til bagsiden"></label></div><p class="note">Bagsiden skal stå på hovedet på arket. Så vender den rigtigt, når posen er foldet.</p><p style="margin: 10px 0 0"><button class="lille" type="button" id="byt">Byt om på forside og bagside</button></p><div class="bagfarve"><strong>Baggrundsfarve</strong><div class="valg"><button class="lille" type="button" id="pipette-back" aria-label="Vælg baggrundsfarve til bagsiden fra trykfilen">Vælg farve fra trykfilen</button><span class="proeve" id="proeve-back" hidden></span><button class="lille" type="button" id="ingen-back" aria-label="Fjern baggrundsfarven fra bagsiden" hidden>Fjern</button></div><div class="cmyk"><label>C<input type="number" id="c-back" min="0" max="100" step="1" aria-label="C i procent, bagsiden"></label><label>M<input type="number" id="m-back" min="0" max="100" step="1" aria-label="M i procent, bagsiden"></label><label>Y<input type="number" id="y-back" min="0" max="100" step="1" aria-label="Y i procent, bagsiden"></label><label>K<input type="number" id="k-back" min="0" max="100" step="1" aria-label="K i procent, bagsiden"></label></div><p class="note" id="farvenote-back" role="status"></p></div></fieldset>
<fieldset id="cmykfelt" hidden><legend>Farver</legend><label class="kryds"><input type="checkbox" id="cmyk"><span>Omregn RGB til CMYK. Vi bruger profilen FOGRA39 til bestrøget papir. Sort og grå tekst bliver ren sort.</span></label><p class="note" id="cmyknote" role="status"></p></fieldset>
${user.role === "admin" ? `<fieldset id="ai"><legend>Lad AI trække grafikken med ud til trykkanten</legend><p class="note" style="margin: 0 0 8px"><span class="beta">Prøve</span><span>Kun du som administrator kan se den. Et billede af siden sendes til Cloudflare. Den originale grafik bliver ikke ændret.</span></p><div class="valg"><button class="lille" type="button" id="ai-front">Forlæng forsiden</button><button class="lille" type="button" id="ai-back">Forlæng bagsiden</button><button class="lille" type="button" id="ai-fortryd" hidden>Fortryd</button></div><label class="kryds"><input type="checkbox" id="ai-bred" checked><span>Træk også grafikken ud over de hvide kanter på 4 mm i siderne.</span></label><p class="note" id="ainote" role="status">Der kan laves ${PER_DAY} billeder om dagen gratis.</p></fieldset>
` : ""}<fieldset><legend>Placering</legend><div class="valg" style="margin-bottom: 10px"><button class="lille" type="button" id="flyt-frame">Klippehjørner</button><button class="lille" type="button" id="flyt-front">Forsiden</button><button class="lille" type="button" id="flyt-back">Bagsiden</button><button class="lille" type="button" id="flyt-line">Frøkodelinje</button></div><div class="par"><label>Til højre i mm<input type="number" id="dx" step="0.1"></label><label>Nedad i mm<input type="number" id="dy" step="0.1"></label></div><p style="margin: 10px 0 0"><button class="lille" type="button" id="nulstil">Sæt tilbage</button></p></fieldset>
<fieldset><legend>Frøkodelinje</legend><p class="note" id="linjenote" style="margin: 0 0 8px"></p><div id="linjefelter"><div class="par"><label id="felt-nl">NL-nummer<input type="text" id="nl" maxlength="16" autocomplete="off" value="NL-364334274"></label><label id="felt-lot">Lot nr.<input type="text" id="lot" maxlength="24" autocomplete="off"></label><label>Størrelse i pt<input type="number" id="punkt" min="2" max="12" step="0.5" value="3"></label><label>Farve<select id="farve"><option value="sort">Sort</option><option value="hvid">Hvid</option></select></label></div><div class="valg" style="margin-top: 10px"><button class="lille" type="button" id="stil-left">4 mm fra venstre kant</button><button class="lille" type="button" id="stil-middle">I midten</button><button class="lille" type="button" id="stil-right">4 mm fra højre kant</button><button class="lille" type="button" id="drej-line">Drej linjen 180 grader</button></div><p class="note" id="linjeadvarsel" role="status"></p></div></fieldset>
<fieldset><legend>Kanter og markering</legend><label class="kryds"><input type="checkbox" id="hvid"><span>Hold 4 mm hvid kant i hver side. Grafikken skæres af ved den orange streg.</span></label><label class="kryds"><input type="checkbox" id="plet"><span>Sæt den sorte markering på 2 x 10 mm ind øverst til venstre.</span></label></fieldset>
<button class="knap" type="button" id="lav">Lav trykfilen</button><p id="lavstatus" role="status" style="margin: 12px 0 0; font-weight: 600"></p></div></div></section>
<h2>Det skal filen overholde</h2>
<ul style="max-width: 760px; margin: 0; padding-left: 22px">
<li>Forside og bagside ligger i samme fil på én side. Arket er 62,09 x 158 mm, 87,09 x 254 mm eller 101,6 x 305 mm.</li>
<li>3 mm til beskæring foroven og forneden og 4 mm hvid kant i hver side. Ved oplag under 10.000 stk. kan vi nogle gange trykke helt ud til kanten. Spørg os først, om det kan godkendes.</li>
<li>Farver i CMYK eller PANTONE.</li>
<li>Billeder på mindst 210 DPI.</li>
<li>Sort er 100% sort og sat til overprint.</li>
<li>Laget STANS og hjælpelinjerne er slettet.</li>
<li>Frøkodelinjen og den sorte markering på 2 x 10 mm er med.</li>
</ul>
<p style="margin: 18px 0 0"><a href="/froeposer/" style="font-weight: 600">Hent vores trykskabeloner</a></p>
<script type="module" src="/js/grafiktest.js"></script>`, { script: "grafiktest" });

export const notFound = (user) => page(user, "/forhandler/", "Siden findes ikke", `<a href="/forhandler/">Gå til forsiden for forhandlere</a>`, "", { status: 404 });
const waiting = (user) => page(user, "/forhandler/", "Tak, vi ser på det", `<strong>${esc(user.company)}</strong> <span>er oprettet som forhandler. I kan se priser, teste grafik og hente fotos, så snart vi har godkendt jer. Haster det, så skriv til</span> <a href="mailto:info@promoseeds.flowers">info@promoseeds.flowers</a>`, "");

// Bruges af scripts/build-sider.mjs til at finde tekster, der mangler oversættelse
export const previews = () => {
  const user = { email: "", company: "", role: "forhandler", approved: true, sees_prices: true };
  const photo = { id: "a.jpg", name: "", group: "Fotos", w: 1, h: 1, size: 1 };
  return [front(user), artwork(user), waiting({ ...user, approved: false }), ...productPreviews(user, { ...user, role: "admin" }), noPrices(user), notFound(user), ...adminPages(photo), page(user, "/forhandler/priser/", "Priser 2027", "", "<a>Hent prislisten som PDF</a>")].map((p) => p.html);
};
const adminPages = (photo) => {
  const user = { role: "admin", approved: true, sees_prices: true }, r = { id: 1, created: "01.01.2027 12:00", company: "", name: "", email: "" };
  const news = ["stod allerede på listen", "tilmeldt", "afventer bekræftelse fra forhandleren", "tilmelding mislykkedes"];
  return [...customerPreviews(user), artwork(user), usersPage(user, [], ""), ...Object.values(NOTES).map((n) => usersPage(user, news.map((newsletter, i) => ({ ...r, newsletter, approved: i > 1 })), n)), upload(user, []), upload(user, [photo]), noPrices(user)];
};

export async function dealer(request, env) {
  const url = new URL(request.url);
  const lang = langOf(request);
  const answer = await route(request, env, url, lang);
  return answer instanceof Page ? await answer.response(env, lang) : answer;
}

async function route(request, env, url, lang) {
  const path = url.pathname.startsWith("/api/") ? url.pathname : url.pathname.slice(prefix(lang).length);
  const api = path.startsWith("/api/");
  try {
    const user = await currentUser(request, env);
    if (!user) return api ? new Response("Unauthorized", { status: 401, headers: HEADERS }) : toLogin(request);
    const admin = user.role === "admin";
    if (api) {
      if (!admin || request.headers.get("Origin") !== url.origin) return new Response("Forbidden", { status: 403, headers: HEADERS });
      if (request.method === "PUT") return await store(request, env, url);
      if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { ...HEADERS, Allow: "POST, PUT" } });
      if (path === "/api/kunder") return await changeCustomer(request, env, url, user);
      if (path === "/api/varer") return await changeProduct(request, env);
      if (path === "/api/brugere") return await changeUser(request, env, url);
      if (path === "/api/ai/forlaeng") return await extend(request, env, url, HEADERS);
      const large = path.match(/^\/api\/arkiv\/samlet\/([^/]+)$/);
      if (large) return await largeFile(request, env, url, large[1]);
      if (path === "/api/arkiv/slet") {
        const form = await request.formData(), id = String(form.get("id") || ""), back = String(form.get("tilbage") || "");
        if (PHOTO.test(id)) await env.ARKIV.delete([`foto/${id}`, `lille/${id}`, `stor/${id}`]);
        return go(request, /^\/forhandler\/fotoarkiv\/[a-z0-9/-]*$/.test(back) ? back : "/forhandler/filer/");
      }
      return new Response("Not Found", { status: 404, headers: HEADERS });
    }
    if (!user.approved) {
      if (path !== "/forhandler/") return go(request, "/forhandler/");
      return waiting(user);
    }
    const [, small, large, id] = path.match(/^\/forhandler\/foto\/(?:(lille)\/|(stor)\/)?([^/]+)$/) || [];
    if (id) return await photo(env, id, small, large);
    if (path.startsWith("/forhandler/priser/") && !user.sees_prices) return notFound(user);
    if (path === "/forhandler/priser/katalog.pdf") return await catalogue(env);
    if (!path.endsWith("/")) return go(request, `${path}/`);
    if (path === "/forhandler/") return front(user);
    if (path === "/forhandler/priser/") return await prices(user, env, lang);
    if (path === "/forhandler/test-din-grafik/") return artwork(user);
    if (path.startsWith("/forhandler/fotoarkiv/")) return await archive(user, env, url, path, lang);
    if (admin && path === "/forhandler/kunder/") return await customers(user, env, url);
    const [, kunde] = (admin && path.match(/^\/forhandler\/kunder\/(\d{1,18})\/$/)) || [];
    if (kunde) return (await customer(user, env, url, kunde)) || notFound(user);
    if (admin && path === "/forhandler/brugere/") return await users(user, env, url);
    if (admin && path === "/forhandler/filer/") return upload(user, await photos(env));
    return notFound(user);
  } catch (err) {
    console.error("dealer page failed", path, err?.code, err?.message);
    return api ? Response.json({ ok: false, error: "Noget gik galt" }, { status: 500, headers: HEADERS }) : go(request, "/forhandler/login/?svar=fejl");
  }
}
