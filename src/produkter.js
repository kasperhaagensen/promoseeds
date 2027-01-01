// Produkterne i fotoarkivet. Admin kan rette tekst og foto, og rettelserne lægges oven på de byggede sider, når de vises.
// Grundteksterne bygges til src/varer.js. Rettelserne ligger i R2 som data/varer.json: { id: { tekst: { da: { navn, sort, maal, tekst }, sv: … }, foto, b, h } }
// Siderne har <!--v:ID:felt-->…<!--/v--> omkring det, der kan rettes.
import { go } from "./auth.js";
import { HEADERS, esc, mb, notFound, page, photos } from "./forhandler.js";
import { ordbog } from "./ordbog.js";
import { LANGS, langOf, translator } from "./oversaet.js";
import { varer } from "./varer.js";

const ROOT = "/forhandler/fotoarkiv/";
const FILE = "data/varer.json";
const WEB = /^[a-z0-9-]{1,100}\.jpg$/;
export const KATEGORIER = { froegaver: "Frøgaver", krydderurter: "Krydderurter", groentsager: "Grøntsager", blomster: "Blomster", blandinger: "Frøblandinger", specialiteter: "Specialiteter", kundecases: "Kundecases" };
const SEEDS = Object.keys(KATEGORIER).slice(1);
const LIMIT = { navn: 120, sort: 120, maal: 80, tekst: 1200 };
const LABEL = { navn: "Navn", sort: "Sort", maal: "Vægt og antal frø", tekst: "Tekst" };
const fieldsOf = (v) => (v.kat === "kundecases" ? ["navn"] : v.kat === "froegaver" ? ["navn", "tekst"] : ["navn", "sort", "maal", "tekst"]);
const byId = new Map(varer.map((v) => [v.id, v]));
const find = (kat, id) => varer.find((v) => v.kat === kat && v.id.toLowerCase() === id);
const href = (v) => `${ROOT}${v.kat}/${v.id.toLowerCase()}/`;

async function load(env) {
  const file = await env.ARKIV.get(FILE);
  return { all: file ? JSON.parse(await file.text()) : {}, etag: file?.etag };
}
// Læser, retter og gemmer. Har en anden gemt imens, prøves der igen.
async function change(env, id, edit) {
  for (let i = 0; i < 4; i++) {
    const { all, etag } = await load(env);
    const next = edit(all[id] || {});
    if (next) all[id] = next; else delete all[id];
    if (await env.ARKIV.put(FILE, JSON.stringify(all), { httpMetadata: { contentType: "application/json" }, ...(etag ? { onlyIf: { etagMatches: etag } } : {}) })) return;
  }
  throw new Error("produktet blev ikke gemt");
}

// ---- De offentlige sider ----
const lines = (s) => esc(s).replace(/\n/g, "<br>");
const show = { navn: (s) => esc(s), sort: (s) => (s ? `<p>${esc(s)}</p>` : ""), tekst: (s) => (s ? `<p>${lines(s)}</p>` : ""), maal: (s) => (s ? `${esc(s)}<br>` : "") };
export function applyEdits(html, lang, all) {
  const textOf = (id, field) => all[id]?.tekst?.[lang]?.[field];
  const url = (e) => `/img/vare/${e.foto}`;
  return html.replace(/<!--v:([\w-]+):(\w+)-->([\s\S]*?)<!--\/v-->/g, (whole, id, field, inner) => {
    const e = all[id];
    if (!e) return whole;
    if (field === "foto") {
      const name = textOf(id, "navn");
      let img = inner.match(/<img\b[^>]*>/)?.[0] || '<img src="" alt="" loading="lazy">';
      if (e.foto) img = img.replace(/ src="[^"]*"/, ` src="${url(e)}"`).replace(/ width="\d+"/, ` width="${e.b}"`).replace(/ height="\d+"/, ` height="${e.h}"`);
      // Navnet bruges som alt-tekst på frøgaverne
      if (name && byId.get(id)?.kat === "froegaver") img = img.replace(/ alt="[^"]*"/, () => ` alt="${esc(name)}"`);
      return e.foto ? img : inner.replace(/<img\b[^>]*>/, () => img);
    }
    const text = textOf(id, field === "spoerg" ? "navn" : field);
    if (text === undefined) return whole;
    return field === "spoerg" ? inner.replace(/vare=[^"]*/, () => `vare=${encodeURIComponent(text)}`) : show[field](text);
  }).replace(/(\/\*gaver\*\/)([\s\S]*?)(\/\*slut\*\/)/, (whole, a, json, b) => {
    try {
      const list = JSON.parse(json).map((g) => ({ ...g, navn: textOf(g.id, "navn") ?? g.navn, foto: all[g.id]?.foto ? url(all[g.id]) : g.foto }));
      return a + JSON.stringify(list).replace(/</g, "\\u003c") + b;
    } catch { return whole; }
  });
}
const PAGES = /^\/(?:(?:no|sv|fi|en)\/)?(?:(?:krydderurter|groentsager|blomster|blandinger|specialiteter|froeposer|froegaver|priser|kundecases)\/)?$/;
export async function publicPage(request, env, url) {
  const photoId = url.pathname.match(/^\/img\/vare\/([^/]+)$/)?.[1];
  if (photoId) {
    const file = WEB.test(photoId) && (await env.ARKIV.get(`vare/${photoId}`));
    if (!file) return new Response("Not Found", { status: 404 });
    return new Response(file.body, { headers: { "Content-Type": "image/jpeg", "Content-Length": String(file.size), "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
  }
  if (request.method !== "GET" || !PAGES.test(url.pathname)) return env.ASSETS.fetch(request);
  // Kan rettelserne ikke læses, vises siden, som den er bygget
  const [answer, all] = await Promise.all([env.ASSETS.fetch(request), load(env).then((x) => x.all).catch((err) => { console.error("product edits failed", err?.message); return {}; })]);
  if (answer.status !== 200 || !Object.keys(all).length) return answer;
  const headers = new Headers(answer.headers);
  for (const h of ["ETag", "Content-Length", "Content-Encoding", "Last-Modified"]) headers.delete(h);
  return new Response(applyEdits(await answer.text(), langOf(request), all), { headers });
}

// ---- Fotoarkivet bag login ----
const HINT = [...varer].sort((a, b) => b.id.length - a.id.length).map((v) => [v.id.toLowerCase(), v]);
// Filnavnet begynder med varenummeret eller produktets navn, fx b10080-mark.jpg eller terrakottapotte.jpg
const productOf = (photo) => HINT.find(([id]) => photo.id.startsWith(id) && !/[a-z0-9]/.test(photo.id[id.length]))?.[1];
const view = (v, e, lang) => ({
  ...Object.fromEntries(fieldsOf(v).map((f) => [f, e?.tekst?.[lang]?.[f] ?? v[f] ?? ""])),
  foto: e?.foto ? `/img/vare/${e.foto}` : v.foto,
});
const css = `<style>.arkiv{list-style:none;margin:20px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:20px}.arkiv .kort{padding:14px 14px 18px}.arkiv a.kort{display:block;height:100%;text-decoration:none}.arkiv h3{margin:14px 6px 2px;overflow-wrap:anywhere}.arkiv p{margin:0 6px;font-size:15px;color:#4A5D50;overflow-wrap:anywhere}.arkiv img,.tom{display:block;width:100%;aspect-ratio:4/3;object-fit:contain;background:#EEF2EA;border-radius:16px}.sti{font-size:15px;margin:0 0 24px}.antal{display:inline-block;margin-top:8px;font-size:13px;font-weight:600;padding:2px 10px;border-radius:999px;background:#DCE6D6;color:#2F5A3E}
.produkt{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:24px;align-items:start}@media(max-width:820px){.produkt{grid-template-columns:minmax(0,1fr)}}.produkt .stort{display:block;width:100%;max-height:420px;object-fit:contain;border-radius:16px;background:#EEF2EA}
.ret label{display:block;font-weight:600;font-size:16px;margin:0 0 14px}.ret input:not([type=file]),.ret textarea{display:block;box-sizing:border-box;width:100%;margin-top:6px;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:11px 14px;font:inherit;font-weight:400}.ret input[type=file]{font:inherit;max-width:100%}.ret fieldset{border:none;border-top:1px solid #DCE6D6;margin:0;padding:16px 0 4px;min-width:0}.ret legend{float:left;width:100%;font-weight:700;padding:0;margin-bottom:10px}.ret legend+*{clear:both}.ret summary,.arkiv summary{cursor:pointer;font-weight:600}#log{margin:14px 0 0;padding-left:20px}</style>`;
const files = (list, admin, back) => `<ul class="arkiv">${list.map((p) => `<li class="kort"><img src="/forhandler/foto/lille/${p.id}" alt="${esc(p.name)}" loading="lazy"><h3>${esc(p.name)}</h3><p>${p.w ? `${p.w} x ${p.h} pixels · ` : ""}${mb(p.size)}</p><p style="margin-top: 10px"><a href="/forhandler/foto/${p.id}" download style="font-weight: 600">Hent foto</a></p>${admin && back ? `<p><button class="let" type="button" data-brug="${p.id}">Brug på hjemmesiden</button></p>` : ""}${admin ? `<details style="margin: 4px 6px 0"><summary>Slet</summary><form action="/api/arkiv/slet" method="post"><input type="hidden" name="id" value="${p.id}"><input type="hidden" name="tilbage" value="${back || `${ROOT}andre/`}"><button class="let" type="submit">Ja, slet fotoet</button></form></details>` : ""}</li>`).join("")}</ul>`;
const NOTES = {
  gemt: "Produktet er gemt, og hjemmesiden er opdateret.",
  sprog: "Produktet er gemt. Du har kun rettet den danske tekst. Ret også de andre sprog, hvis de skal passe til.",
  foto: "Fotoet på hjemmesiden er skiftet.",
  nulstillet: "Produktet har fået sin oprindelige tekst og sit oprindelige foto tilbage.",
};
const count = (n) => (n ? `<span class="antal">${n === 1 ? "1 foto i høj opløsning" : `${n} fotos i høj opløsning`}</span>` : "");

export function archiveFront(user, list) {
  const sorted = (kat) => list.filter((p) => productOf(p)?.kat === kat).length, other = list.filter((p) => !productOf(p)).length;
  const tile = (kat) => `<a class="kort" href="${ROOT}${kat}/" style="text-decoration: none"><h3>${KATEGORIER[kat]}</h3><p style="margin: 0; color: #3A4D40">${kat === "kundecases" ? "Frøposer, vi har lavet" : `${varer.filter((v) => v.kat === kat).length} produkter`}</p>${count(sorted(kat))}</a>`;
  return page(user, ROOT, "Fotoarkiv", "Find tekster og fotos til vores produkter. Fotos i høj opløsning må I hente og bruge i jeres egen markedsføring.", `${css}<h2 style="margin-top: 0">Frøgaver</h2><div class="gitter" style="margin-top: 20px">${tile("froegaver")}</div>
<h2>Frøposer</h2><div class="gitter" style="margin-top: 20px">${SEEDS.map(tile).join("\n")}</div>
${other ? `<h2>Andre fotos</h2><div class="gitter" style="margin-top: 20px"><a class="kort" href="${ROOT}andre/" style="text-decoration: none"><h3>Andre fotos</h3>${count(other)}</a></div>` : ""}`);
}
const trail = (kat, last) => `<nav class="sti" aria-label="Fotoarkiv"><a href="${ROOT}">Fotoarkiv</a> / ${kat === "froegaver" || !KATEGORIER[kat] ? "" : "<span>Frøposer</span> / "}${last ? `<a href="${ROOT}${kat}/">${KATEGORIER[kat]}</a>` : `<span>${KATEGORIER[kat] || "Andre fotos"}</span>`}</nav>`;
export function categoryPage(user, kat, list, all, lang) {
  const admin = user.role === "admin";
  if (kat === "andre") return page(user, `${ROOT}andre/`, "Andre fotos", "Fotos, der ikke hører til et bestemt produkt.", `${css}${trail(kat)}${list.some((p) => !productOf(p)) ? files(list.filter((p) => !productOf(p)), admin) : "<p>Der er ikke lagt fotos op endnu.</p>"}`);
  const item = (v) => {
    const x = view(v, all[v.id], lang);
    return `<li><a class="kort" href="${href(v)}">${x.foto ? `<img src="${esc(x.foto)}" alt="" loading="lazy">` : `<span class="tom"></span>`}<h3>${esc(x.navn)}</h3>${x.sort ? `<p>${esc(x.sort)}</p>` : ""}${/^B\d/.test(v.id) ? `<p>Varenr. ${v.id}</p>` : ""}<p>${count(list.filter((p) => productOf(p) === v).length)}</p></a></li>`;
  };
  return page(user, `${ROOT}${kat}/`, KATEGORIER[kat], admin ? "Vælg et produkt for at rette tekst og foto eller lægge fotos op i høj opløsning." : "Vælg et produkt for at se teksten og hente fotos i høj opløsning.", `${css}${trail(kat)}<ul class="arkiv">${varer.filter((v) => v.kat === kat).map(item).join("\n")}</ul>`);
}
// Teksten på et sprog, som den er bygget
const original = (v, f, lang) => (lang === "da" || !v[f] ? v[f] || "" : translator(ordbog[lang], lang)(v[f]));
export function productPage(user, v, list, edit, lang, code) {
  const admin = user.role === "admin", x = view(v, edit, lang), mine = list.filter((p) => productOf(p) === v);
  const field = (l, f) => {
    const name = `${f}_${l}`, value = edit?.tekst?.[l]?.[f] ?? original(v, f, l);
    return `<label><span>${LABEL[f]}</span>${f === "tekst" ? `<textarea name="${name}" rows="4" maxlength="${LIMIT[f]}">${esc(value)}</textarea>` : `<input name="${name}" maxlength="${LIMIT[f]}" value="${esc(value)}"${f === "navn" && l === "da" ? " required" : ""}>`}</label>`;
  };
  const set = (l) => `<fieldset><legend>${LANGS[l][0]}</legend><div>${fieldsOf(v).map((f) => field(l, f)).join("")}</div></fieldset>`;
  const form = (action, body) => `<form action="/api/varer" method="post"><input type="hidden" name="id" value="${v.id}"><input type="hidden" name="handling" value="${action}">${body}</form>`;
  return page(user, href(v), x.navn, x.sort ? esc(x.sort) : "", `${css}${Object.hasOwn(NOTES, code) ? `<p class="svar" role="status">${NOTES[code]}</p>` : ""}${trail(v.kat, true)}
<div class="produkt"><div class="kort">${x.foto ? `<img class="stort" src="${esc(x.foto)}" alt="">` : "<p>Foto er på vej</p>"}${admin ? `<div class="ret" style="margin-top: 18px"><label>Skift foto på hjemmesiden<input id="webfoto" type="file" accept=".jpg,.jpeg,.png,.webp" style="display: block; margin-top: 8px"></label></div>` : ""}</div>
<div class="kort">${admin ? `<div class="ret"><h3>Ret teksten på hjemmesiden</h3>${form("gem", `${set("da")}<details style="margin: 6px 0 18px"><summary>De andre sprog</summary><div style="margin-top: 14px">${Object.keys(LANGS).filter((l) => l !== "da").map(set).join("")}</div></details><button class="knap" type="submit">Gem</button>`)}
${edit ? `<details style="margin-top: 20px"><summary>Gå tilbage til det oprindelige</summary><p>Dine rettelser af tekst og foto på produktet bliver slettet. Fotos i høj opløsning bliver liggende.</p>${form("nulstil", `<button class="let" type="submit">Ja, brug det oprindelige</button>`)}</details>` : ""}</div>` : `${x.tekst ? `<p style="margin: 0 0 12px">${lines(x.tekst)}</p>` : ""}<p style="margin: 0; color: #3A4D40">${x.maal ? `<span>${esc(x.maal)}</span><br>` : ""}${/^B\d/.test(v.id) ? `Varenr. ${v.id}` : ""}</p>`}</div></div>
<h2>Fotos i høj opløsning</h2>${mine.length ? files(mine, admin, href(v)) : "<p>Der er ikke lagt fotos op endnu.</p>"}
${admin ? `<div class="kort ret" style="max-width: 720px; margin-top: 24px"><h3>Læg fotos op i høj opløsning</h3><p style="margin: 0 0 14px; color: #3A4D40">JPG, PNG eller WebP, højst 95 MB pr. foto. Kunder med login kan hente dem til eget brug.</p><input id="storfoto" type="file" multiple accept=".jpg,.jpeg,.png,.webp" aria-label="Vælg fotos i høj opløsning"><ul id="log" role="status"></ul></div>
<script type="module" src="/js/filer.js" data-vare="${v.id.toLowerCase()}"></script>` : ""}`, { script: admin ? "filer" : undefined });
}

export async function archive(user, env, url, path, lang) {
  const [, kat, id] = path.match(/^\/forhandler\/fotoarkiv\/(?:([a-z]+)\/(?:([a-z0-9-]+)\/)?)?$/) || [];
  if (!kat) return path === ROOT ? archiveFront(user, await photos(env)) : notFound(user);
  if (kat !== "andre" && !Object.hasOwn(KATEGORIER, kat)) return notFound(user);
  const v = id && find(kat, id);
  if (id && !v) return notFound(user);
  const [list, { all }] = await Promise.all([photos(env), load(env)]);
  return v ? productPage(user, v, list, all[v.id], lang, url.searchParams.get("svar")) : categoryPage(user, kat, list, all, lang);
}

const dropPhoto = (env, name) => (name ? env.ARKIV.delete(`vare/${name}`) : null);
export async function changeProduct(request, env) {
  const data = Object.fromEntries(await request.formData());
  const v = byId.get(String(data.id || ""));
  if (!v) return go(request, ROOT);
  const back = (code) => go(request, `${href(v)}?svar=${code}`);
  if (data.handling === "nulstil") {
    let old;
    await change(env, v.id, (e) => { old = e.foto; return null; });
    await dropPhoto(env, old);
    return back("nulstillet");
  }
  if (data.handling !== "gem") return go(request, href(v));
  let danish = false, others = false;
  await change(env, v.id, (e) => {
    const tekst = {};
    danish = others = false;
    for (const l of Object.keys(LANGS)) for (const f of fieldsOf(v)) {
      const given = data[`${f}_${l}`];
      if (given === undefined) continue;
      const clean = (f === "tekst" ? String(given).replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]+/gu, " ") : String(given).replace(/[\p{Cc}\u2028\u2029]+/gu, " ")).trim().slice(0, LIMIT[f]);
      const base = original(v, f, l);
      // Et tomt navn giver det oprindelige tilbage
      const now = f === "navn" && !clean ? base : clean;
      if (now !== (e.tekst?.[l]?.[f] ?? base)) { if (l === "da") danish = true; else others = true; }
      if (now !== base) (tekst[l] ||= {})[f] = now;
    }
    const next = { ...e, tekst };
    if (!Object.keys(tekst).length) delete next.tekst;
    return Object.keys(next).length ? next : null;
  });
  return back(danish && !others && v.kat !== "kundecases" ? "sprog" : "gemt");
}
// Det foto, der vises på hjemmesiden. Browseren har gjort det mindre og fjernet EXIF.
export async function storeWebPhoto(request, env, url, id, answer) {
  const v = varer.find((x) => x.id.toLowerCase() === id);
  const [b, h] = ["b", "h"].map((k) => Number(url.searchParams.get(k)));
  if (!v || ![b, h].every((n) => Number.isInteger(n) && n > 0 && n <= 2000)) return answer(400, "Filnavnet kan ikke bruges");
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > 3e6 || data[0] !== 0xff || data[1] !== 0xd8) return answer(400, "billedet kan ikke læses");
  const name = `${id}-${Date.now().toString(36)}.jpg`;
  await env.ARKIV.put(`vare/${name}`, data, { httpMetadata: { contentType: "image/jpeg" } });
  let old;
  await change(env, v.id, (e) => { old = e.foto; return { ...e, foto: name, b, h }; });
  await dropPhoto(env, old);
  return answer(200);
}

// Til scripts/build-sider.mjs, der finder tekster uden oversættelse
export function productPreviews(user, admin) {
  const list = [["terrakottapotte.jpg", ""], ["b10080.jpg", "Vækstkort, åbent"], ["b10080-x.jpg", ""], ["x.jpg", "Udvalg af frøposer"]].map(([id, name]) => ({ id, name, w: 1, h: 1, size: 1 }));
  const seed = byId.get("B10080"), gift = byId.get("terrakottapotte");
  return [archiveFront(user, list), ...[...Object.keys(KATEGORIER), "andre"].flatMap((k) => [categoryPage(user, k, list, {}, "da"), categoryPage(admin, k, [], {}, "da")]),
    productPage(user, seed, list, null, "da"), productPage(user, gift, [], null, "da"), productPage(user, { ...seed, foto: "" }, [], null, "da"), ...Object.keys(NOTES).map((c) => productPage(admin, seed, list, {}, "da", c))];
}
