// Kundelisten. Kun admin ser den. En kunde kan have flere brugere, og de vælger selv adgangskode via et engangslink.
import { createLink, go as _go, withDb } from "./auth.js";
import { esc, page } from "./forhandler.js";
import { mail } from "./mails.js";
import { LANGS, prefix, siteOf } from "./oversaet.js";

const LIST = "/forhandler/kunder/";
export const INVITE_DAYS = 14;
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const line = (v, max) => String(v ?? "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim().slice(0, max);
const ID = /^\d{1,18}$/;

const OK = {
  oprettet: "Kunden er oprettet. Nu kan du tilføje brugere.",
  gemt: "Kunden er gemt.",
  slettet: "Kunden og kundens brugere er slettet.",
  brugerslettet: "Brugeren er slettet.",
};
const BAD = {
  mangler: "Skriv kundens navn.",
  brugermangler: "Skriv brugerens navn og en rigtig e-mailadresse.",
  findes: "Der findes allerede en bruger med den e-mail.",
};
const noteOf = (code) => (Object.hasOwn(OK, code) ? `<p class="svar" role="status">${OK[code]}</p>` : Object.hasOwn(BAD, code) ? `<p class="svar fejl" role="alert">${BAD[code]}</p>` : "");

const css = `<style>.felter{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:16px;max-width:760px}.felter label,.soeg label{display:flex;flex-direction:column;gap:6px;font-weight:600;font-size:16px;min-width:0}.felter input,.felter textarea,.felter select,.soeg input,.link input{box-sizing:border-box;width:100%;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:11px 14px;font:inherit;font-weight:400}.felter .bred{grid-column:1/-1}.felter .flueben{flex-direction:row;gap:10px;align-items:flex-start;font-weight:400}.felter .flueben input{width:20px;height:20px;flex:none;margin:2px 0 0}.soeg{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 24px;max-width:560px}.soeg label{flex:1 1 200px}.soeg .knap{align-self:flex-end}.kort summary{cursor:pointer;font-weight:600}.status{display:inline-block;font-size:14px;font-weight:600;padding:2px 10px;border-radius:999px;background:#DCE6D6;color:#2F5A3E}.status.nej{background:#F6E3B0;color:#5A4300}.valgmuligheder{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:flex-start}</style>`;

const fields = (c = {}) => `<label>Virksomhed<input name="navn" required maxlength="160" autocomplete="off" value="${esc(c.name)}"></label>
<label>CVR-nummer<input name="cvr" maxlength="30" autocomplete="off" value="${esc(c.vat)}"></label>
<label>Telefon<input name="telefon" type="tel" maxlength="40" autocomplete="off" value="${esc(c.phone)}"></label>
<label>Adresse<input name="adresse" maxlength="200" autocomplete="off" value="${esc(c.address)}"></label>
<label class="bred">Note, som kun du kan se<textarea name="note" rows="3" maxlength="2000">${esc(c.note)}</textarea></label>
<label class="bred flueben"><input type="checkbox" name="priser" value="1"${c.sees_prices ? " checked" : ""}><span>Kundens brugere må se forhandlerpriserne.</span></label>`;
const form = (action, hidden, body) => `<form action="/api/kunder" method="post"><input type="hidden" name="handling" value="${action}">${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}${body}</form>`;

export function listPage(user, rows, { q = "", code = "", total = rows.length } = {}) {
  const item = (c) => `<a class="kort" href="${LIST}${c.id}/" style="text-decoration: none; overflow-wrap: anywhere"><h3>${esc(c.name)}</h3><p style="margin: 0; color: #3A4D40"><span>${c.users} ${Number(c.users) === 1 ? "bruger" : "brugere"}</span><br><span>${c.sees_prices ? "Ser forhandlerpriser" : "Ser ikke forhandlerpriser"}</span></p></a>`;
  return page(user, LIST, "Kundeliste", "Kun du som administrator kan se listen. Vælg en kunde for at rette oplysninger og styre brugerne.", `${css}${noteOf(code)}
<details class="kort" style="max-width: 820px; margin-bottom: 32px"${Object.hasOwn(BAD, code) ? " open" : ""}><summary>Opret ny kunde</summary><div style="margin-top: 18px">${form("opret", {}, `<div class="felter">${fields()}<button class="knap" type="submit">Opret kunde</button></div>`)}</div></details>
${total ? `<form class="soeg" method="get"><label>Søg efter kunde, bruger eller e-mail<input type="search" name="q" maxlength="100" value="${esc(q)}"></label><button class="knap" type="submit">Søg</button></form>` : ""}
${rows.length ? `<div class="gitter">${rows.map(item).join("\n")}</div>` : `<p>${q ? "Ingen kunder passer til søgningen." : "Ingen kunder endnu."}</p>`}`);
}

// link: et nyt engangslink, som kun vises her, lige efter det er lavet
export function customerPage(user, c, people, { code = "", link } = {}) {
  const person = (r) => `<div class="kort" style="overflow-wrap: anywhere"><h3>${esc(r.name)}</h3><p style="margin: 0 0 12px; color: #3A4D40"><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>${r.phone ? `<br>${esc(r.phone)}` : ""}<br><span class="status${r.ready ? "" : " nej"}">${r.ready ? "Har valgt adgangskode" : "Har ikke valgt adgangskode endnu"}</span>${r.last_login ? `<br><span>Sidst logget ind</span> ${r.last_login}` : ""}</p>
<div class="valgmuligheder">${form("link", { kunde: c.id, bruger: r.id }, `<button class="let" type="submit">Lav nyt link til adgangskode</button>`)}
<details style="padding-top: 10px"><summary>Slet bruger</summary>${form("sletbruger", { kunde: c.id, bruger: r.id }, `<button class="let" type="submit">Ja, slet brugeren</button>`)}</details></div></div>`;
  return page(user, `${LIST}${c.id}/`, c.name, `<a href="${LIST}">Tilbage til kundelisten</a>`, `${css}${noteOf(code)}
${link ? `<div class="svar link" role="status"><p style="margin: 0 0 10px">${link.sent ? "Brugeren har fået en mail med et link, hvor de selv vælger adgangskode." : "Mailen kunne ikke sendes. Kopiér linket, og send det selv til brugeren."}</p><label><strong>${esc(link.email)}</strong><input readonly value="${esc(link.url)}" aria-label="Link til at vælge adgangskode" onfocus="this.select()" style="margin: 6px 0"></label><p style="margin: 0; font-size: 15px">Linket virker i ${INVITE_DAYS} dage og kan bruges én gang. Det bliver kun vist her nu.</p></div>` : ""}
<h2 style="margin-top: 0">Brugere</h2>
${people.length ? `<div class="gitter" style="margin: 20px 0">${people.map(person).join("\n")}</div>` : "<p>Kunden har ingen brugere endnu.</p>"}
<details class="kort" style="max-width: 820px"${people.length && !Object.hasOwn(BAD, code) ? "" : " open"}><summary>Tilføj bruger</summary><p style="color: #3A4D40">Brugeren får et link og vælger selv sin adgangskode første gang.</p>${form("tilfoej", { kunde: c.id }, `<div class="felter"><label>Navn<input name="navn" required maxlength="120" autocomplete="off"></label><label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="off"></label><label>Telefon<input name="telefon" type="tel" maxlength="40" autocomplete="off"></label><label>Sprog<select name="sprog">${Object.entries(LANGS).map(([k, [name]]) => `<option value="${k}">${name}</option>`).join("")}</select></label><button class="knap" type="submit">Tilføj bruger</button></div>`)}</details>
<h2>Oplysninger</h2><div class="kort" style="max-width: 820px">${form("gem", { kunde: c.id }, `<div class="felter">${fields(c)}<button class="knap" type="submit">Gem</button></div>`)}
<details style="margin-top: 22px"><summary>Slet kunde</summary><p>Kunden og alle kundens brugere bliver slettet. Det kan ikke fortrydes.</p>${form("slet", { kunde: c.id }, `<button class="let" type="submit">Ja, slet kunden</button>`)}</details></div>`);
}

// Gør en godkendt forhandler til kunde. Uden valgt kunde oprettes en ny med virksomhedens navn.
export async function adopt(sql, userId, customerId) {
  await sql.begin(async (tx) => {
    const [u] = await tx`select id, company, name, email, phone from site_users where id = ${userId} and customer_id is null and role <> 'admin' for update`;
    if (!u) return;
    let [c] = customerId ? await tx`select id, name from site_customers where id = ${customerId}` : [];
    if (!c) [c] = await tx`insert into site_customers (name, phone, sees_prices) values (${u.company || u.name || u.email}, ${u.phone}, true) returning id, name`;
    await tx`update site_users set customer_id = ${c.id}, company = ${c.name} where id = ${u.id}`;
  });
}

const load = async (sql, id) => {
  const [c] = await sql`select * from site_customers where id = ${id} and now() is not null`;
  const people = c ? await sql`select id, email, name, phone, password_hash is not null as ready,
    to_char(last_login_at at time zone 'Europe/Copenhagen', 'DD.MM.YYYY HH24:MI') as last_login
    from site_users where customer_id = ${id} and now() is not null order by lower(name), id` : [];
  return { c, people };
};

export async function customers(user, env, url) {
  const code = url.searchParams.get("svar") || "";
  const q = line(url.searchParams.get("q"), 100);
  return withDb(env, async (sql) => {
    // Forhandlere, der blev godkendt, før kundelisten fandtes
    for (const u of await sql`select id from site_users where customer_id is null and approved_at is not null and role <> 'admin' and now() is not null`) await adopt(sql, u.id);
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = await sql`select c.id, c.name, c.sees_prices, (select count(*) from site_users u where u.customer_id = c.id) as users from site_customers c
      where now() is not null and (${q} = '' or c.name ilike ${like} or c.vat ilike ${like}
        or exists (select 1 from site_users u where u.customer_id = c.id and (u.name ilike ${like} or u.email ilike ${like}))) order by lower(c.name), c.id`;
    return listPage(user, rows, { q, code, total: rows.length || q.length });
  });
}
export async function customer(user, env, url, id) {
  const { c, people } = await withDb(env, (sql) => load(sql, id));
  return c ? customerPage(user, c, people, { code: url.searchParams.get("svar") || "" }) : null;
}

async function invite(env, url, person, lang) {
  const link = await withDb(env, (sql) => createLink(sql, person.id, INVITE_DAYS * 24));
  const address = `${siteOf(url)}${prefix(lang)}/forhandler/adgangskode/#${link}`;
  let sent = true;
  try {
    await env.EMAIL.send({
      from: { email: env.CONTACT_FROM, name: "Promo Seeds" },
      to: person.email,
      replyTo: env.CONTACT_TO,
      ...mail("invitation", lang, { navn: person.name, dage: INVITE_DAYS, link: address }),
    });
  } catch (err) {
    sent = false;
    console.error("invitation mail failed", err?.code, err?.message);
  }
  return { url: address, email: person.email, sent };
}

export async function changeCustomer(request, env, url, user) {
  const go = (path) => _go(request, path);
  const data = Object.fromEntries(await request.formData());
  const info = { name: line(data.navn, 160), vat: line(data.cvr, 30), phone: line(data.telefon, 40), address: line(data.adresse, 200), note: String(data.note ?? "").trim().slice(0, 2000), sees_prices: data.priser === "1" };
  if (data.handling === "opret") {
    if (!info.name) return go(`${LIST}?svar=mangler`);
    const [c] = await withDb(env, (sql) => sql`insert into site_customers ${sql(info)} returning id`);
    return go(`${LIST}${c.id}/?svar=oprettet`);
  }
  const id = String(data.kunde || ""), person = String(data.bruger || "");
  if (!ID.test(id)) return go(LIST);
  const here = `${LIST}${id}/`;
  if (data.handling === "gem") {
    if (!info.name) return go(`${here}?svar=mangler`);
    await withDb(env, (sql) => sql.begin(async (tx) => {
      await tx`update site_customers set ${tx(info)} where id = ${id}`;
      await tx`update site_users set company = ${info.name} where customer_id = ${id}`;
    }));
    return go(`${here}?svar=gemt`);
  }
  if (data.handling === "slet") {
    await withDb(env, (sql) => sql`delete from site_customers where id = ${id}`);
    return go(`${LIST}?svar=slettet`);
  }
  let added;
  if (data.handling === "tilfoej") {
    const name = line(data.navn, 120), email = line(data.email, 255).toLowerCase(), lang = Object.hasOwn(LANGS, data.sprog) ? data.sprog : "da";
    if (!name || !EMAIL_RE.test(email) || email.length > 254) return go(`${here}?svar=brugermangler`);
    [added] = await withDb(env, (sql) => sql`insert into site_users (email, name, phone, language, company, customer_id, approved_at)
      select ${email}, ${name}, ${line(data.telefon, 40) || null}, ${lang}, c.name, c.id, now() from site_customers c where c.id = ${id}
      on conflict (email) do nothing returning id, email, name, language`);
    if (!added) return go(`${here}?svar=findes`);
  } else if (ID.test(person) && data.handling === "sletbruger") {
    await withDb(env, (sql) => sql`delete from site_users where id = ${person} and customer_id = ${id} and role <> 'admin'`);
    return go(`${here}?svar=brugerslettet`);
  } else if (ID.test(person) && data.handling === "link") {
    [added] = await withDb(env, (sql) => sql`select id, email, name, language from site_users where id = ${person} and customer_id = ${id} and role <> 'admin' and now() is not null`);
  }
  if (!added) return go(here);
  const link = await invite(env, url, added, added.language);
  const { c, people } = await withDb(env, (sql) => load(sql, id));
  return c ? customerPage(user, c, people, { link }) : go(LIST);
}

// Til scripts/build-sider.mjs, der finder tekster uden oversættelse
export function customerPreviews(user) {
  const c = { id: 1, name: "Kunde", users: 1 }, r = { id: 1, name: "", email: "", ready: true, last_login: "01.01.2027 12:00" };
  const link = { email: "", url: "" };
  return [listPage(user, []), listPage(user, [], { q: "x" }), listPage(user, [c, { ...c, users: 2, sees_prices: true }]), ...[...Object.keys(OK), ...Object.keys(BAD)].map((code) => customerPage(user, c, [], { code })), customerPage(user, c, [r, { ...r, ready: false }], { link: { ...link, sent: true } }), customerPage(user, c, [], { link })];
}
