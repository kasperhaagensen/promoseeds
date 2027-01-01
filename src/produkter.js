// Produkterne i fotoarkivet. Admin kan rette tekst og foto og oprette nye produkter og kategorier. Det hele lægges oven på de byggede sider, når de vises.
// Grundteksterne bygges til src/varer.js. Rettelserne ligger i R2 som data/varer.json:
//   { id: { tekst: { da: { navn, sort, maal, tekst }, sv: … }, foto, b, h, venter: { sv: ["navn"] } } }
// Nye produkter har også { ny: kategori, nr, oeko, plantepas }, og nye kategorier ligger som "kat-adresse" med { kategori: "froegaver" eller "froeposer" }.
// venter er de felter, der mangler at blive oversat. Siderne har <!--v:ID:felt-->…<!--/v--> omkring det, der kan rettes, og <!--nye:…-->, hvor nyt sættes ind.
import { currentUser, go, hasSession } from "./auth.js";
import { HEADERS, mb, notFound, page, photos } from "./forhandler.js";
import { caseCard, display, esc, giftCard, seedCard, tile } from "./kort.js";
import { ordbog } from "./ordbog.js";
import { LANGS, addresses, langOf, prefix, switcher, translateHtml, translator } from "./oversaet.js";
import { oversaet } from "./oversaetter.js";
import { kategoriside } from "./sider.js";
import { sider } from "./soegning.js";
import { optaget, varer } from "./varer.js";

const ROOT = "/forhandler/fotoarkiv/";
const FILE = "data/varer.json";
const WEB = /^[a-z0-9-]{1,100}\.jpg$/;
const FALLBACK = "/img/froeposer/urter-i-potter.webp";
export const KATEGORIER = { froegaver: "Frøgaver", krydderurter: "Krydderurter", groentsager: "Grøntsager", blomster: "Blomster", blandinger: "Frøblandinger", specialiteter: "Specialiteter", kundecases: "Kundecases" };
const SEEDS = Object.keys(KATEGORIER).slice(1, -1);
const OTHERS = Object.keys(LANGS).filter((l) => l !== "da");
const LIMIT = { navn: 120, sort: 120, maal: 80, tekst: 1200 };
const LABEL = { navn: "Navn", sort: "Sort", maal: "Vægt og antal frø", tekst: "Tekst" };
const fieldsOf = (v) => (v.kategori || v.gruppe === "froegaver" ? ["navn", "tekst"] : v.kat === "kundecases" ? ["navn"] : ["navn", "sort", "maal", "tekst"]);
const slug = (s) => String(s).toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/ö/g, "oe").replace(/ä/g, "ae").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");

// Alle kategorier og produkter, både de byggede og de nye. v.ny er sat på dem, der er oprettet i fotoarkivet.
function catalogue(all) {
  const own = Object.entries(all).map(([id, e]) => ({ id, e }));
  const kats = [...Object.keys(KATEGORIER).map((kat) => ({ kat, gruppe: kat === "froegaver" ? "froegaver" : kat === "kundecases" ? "kundecases" : "froeposer" })),
    ...own.filter(({ e }) => e.kategori).map(({ id, e }) => ({ id, kat: id.slice(4), gruppe: e.kategori, kategori: true, ny: true, ...e.tekst?.da }))];
  const group = new Map(kats.map((k) => [k.kat, k.gruppe]));
  const list = [...varer.map((v) => ({ ...v, gruppe: group.get(v.kat) })),
    ...own.filter(({ e }) => e.ny && group.has(e.ny)).map(({ id, e }) => ({ id, kat: e.ny, gruppe: group.get(e.ny), ny: true, nr: e.nr || "", oeko: e.oeko, plantepas: e.plantepas, ...e.tekst?.da }))];
  const hint = [...list].sort((a, b) => b.id.length - a.id.length).map((v) => [v.id.toLowerCase(), v]);
  return {
    kats, list,
    kat: (name) => kats.find((k) => k.kat === name),
    in: (kat) => list.filter((v) => v.kat === kat),
    byId: (id) => list.find((v) => v.id.toLowerCase() === id) || kats.find((k) => k.id === id),
    // Filnavnet begynder med varenummeret eller produktets navn, fx b10080-mark.jpg eller terrakottapotte.jpg
    of: (photo) => hint.find(([id]) => photo.id.startsWith(id) && !/[a-z0-9]/.test(photo.id[id.length]))?.[1],
  };
}
const katName = (k, all, lang) => (k.ny ? all[k.id]?.tekst?.[lang]?.navn || k.navn : KATEGORIER[k.kat]);
const number = (v) => (v.ny ? v.nr : /^B\d/.test(v.id) ? v.id : "");
const href = (v) => `${ROOT}${v.kat}/${v.kategori ? "" : `${v.id.toLowerCase()}/`}`;

async function load(env) {
  const file = await env.ARKIV.get(FILE);
  return { all: file ? JSON.parse(await file.text()) : {}, etag: file?.etag };
}
// Læser, retter og gemmer. Har en anden gemt imens, prøves der igen. edit retter i all og svarer false, hvis der ikke skal gemmes.
async function changeAll(env, edit) {
  for (let i = 0; i < 4; i++) {
    const { all, etag } = await load(env);
    if (edit(all) === false) return;
    if (await env.ARKIV.put(FILE, JSON.stringify(all), { httpMetadata: { contentType: "application/json" }, ...(etag ? { onlyIf: { etagMatches: etag } } : {}) })) return;
  }
  throw new Error("produktet blev ikke gemt");
}
const change = (env, v, edit) => changeAll(env, (all) => {
  // Er et nyt produkt slettet imens, må det ikke komme tilbage
  if (v.ny && !all[v.id]) return false;
  const next = edit(structuredClone(all[v.id] || {}));
  if (next && Object.keys(next).length) all[v.id] = next; else delete all[v.id];
});

// ---- De offentlige sider ----
const lines = (s) => esc(s).replace(/\n/g, "<br>");
const show = { navn: (s) => esc(s), sort: (s) => (s ? `<p>${esc(s)}</p>` : ""), tekst: (s) => (s ? `<p>${lines(s)}</p>` : ""), maal: (s) => (s ? `${esc(s)}<br>` : "") };
// Et nyt produkt, der ikke er oversat endnu, vises på dansk
const textIn = (e, lang, field) => e?.tekst?.[lang]?.[field] ?? (e?.ny || e?.kategori ? e.tekst?.da?.[field] ?? "" : undefined);

// Det, der skal ind ved <!--nye:…-->. current er den kategori, siden viser.
function additions(c, all, lang, current, admin) {
  const T = lang === "da" ? (s) => s : translator(ordbog[lang], lang), P = prefix(lang);
  const shell = (html) => (lang === "da" ? html : translateHtml(html, lang, ordbog[lang]));
  const own = (kat) => c.in(kat).filter((v) => v.ny);
  const seed = (v) => shell(seedCard({ varenr: v.id, navn: "", oeko: v.oeko, plantepas: v.plantepas }, 9, "%%nr%%")).replace("%%nr%%", () => (v.nr ? esc(T("Varenr. B1")).replace("B1", () => esc(v.nr)) : ""));
  const gift = (v) => shell(giftCard({ id: v.id, navn: "", tekst: "", foto: all[v.id].foto ? "x" : "", bredde: 1, hoejde: 1 }));
  // En kundecase uden foto vises ikke
  const cases = () => own("kundecases").filter((v) => all[v.id].foto).map((v) => shell(caseCard(v.id, { foto: "", kunde: v.navn })));
  // En ny kategori kommer først frem, når der er et produkt i den
  const kats = c.kats.filter((k) => k.ny && c.in(k.kat).length), seeds = kats.filter((k) => k.gruppe === "froeposer"), name = (k) => esc(katName(k, all, lang));
  const links = () => seeds.map((k) => `<a href="${P}/${k.kat}/">${name(k)}</a>`).join("");
  return (where) => {
    // Kun administratoren ser menupunktet, mens værktøjet er en prøve
    if (where === "kunadmin") return admin ? `<a href="/forhandler/design/" style="text-decoration: none">Design din frøpose</a>` : "";
    if (where === "menu" || where === "links") return links();
    if (where === "faner") return seeds.map((k) => `\n<a href="${P}/${k.kat}/"${k.kat === current ? ' aria-current="page"' : ""}>${name(k)}</a>`).join("");
    if (where === "fliser") return seeds.map((k) => `\n${tile(`${P}/${k.kat}/`, picture(k, c, all), katName(k, all, lang))}`).join("");
    if (where === "gavekategorier") return kats.filter((k) => k.gruppe === "froegaver").map((k) => `\n<section id="${k.kat}" style="margin-top: 56px; scroll-margin-top: 20px"><h2 style="${display}; font-weight: 800; font-size: clamp(30px, 4vw, 44px); letter-spacing: -0.03em; line-height: 1.05; margin: 0 0 10px">${name(k)}</h2>\n<p style="margin: 0 0 24px; max-width: 640px; color: #3A4D40">${lines(textIn(all[k.id], lang, "tekst"))}</p>\n<ul class="gaver">\n${own(k.kat).map(gift).join("\n")}\n</ul></section>`).join("");
    const kat = where.match(/^vare:(.+)$/)?.[1];
    if (!kat) return "";
    const cards = kat === "kundecases" ? cases() : own(kat).map(kat === "froegaver" ? gift : seed);
    return cards.length ? `\n${cards.join("\n")}` : "";
  };
}
// Kategoriens foto: sit eget, ellers det første produkts
const picture = (k, c, all) => {
  const foto = all[k.id]?.foto || c.in(k.kat).map((v) => all[v.id]?.foto).find(Boolean);
  return foto ? `/img/vare/${foto}` : FALLBACK;
};
const insert = (html, c, lang, all, current, admin) => {
  const add = additions(c, all, lang, current, admin);
  return html.replace(/<!--nye:([\w:-]+)-->/g, (_, where) => add(where));
};

export function applyEdits(page, lang, all, current, admin) {
  const c = catalogue(all), html = insert(page, c, lang, all, current, admin);
  const textOf = (id, field) => textIn(all[id], lang, field);
  const url = (e) => `/img/vare/${e.foto}`;
  return html.replace(/<!--v:([\w-]+):(\w+)-->([\s\S]*?)<!--\/v-->/g, (whole, id, field, inner) => {
    const e = all[id];
    if (!e) return whole;
    if (field === "foto") {
      const name = textOf(id, "navn");
      let img = inner.match(/<img\b[^>]*>/)?.[0] || '<img src="" alt="" loading="lazy">';
      if (e.foto) img = img.replace(/ src="[^"]*"/, ` src="${url(e)}"`).replace(/ width="\d+"/, ` width="${e.b}"`).replace(/ height="\d+"/, ` height="${e.h}"`);
      // Navnet bruges som alt-tekst på frøgaverne
      if (name && c.byId(id.toLowerCase())?.gruppe === "froegaver") img = img.replace(/ alt="[^"]*"/, () => ` alt="${esc(name)}"`);
      return e.foto ? img : inner.replace(/<img\b[^>]*>/, () => img);
    }
    const text = textOf(id, field === "spoerg" ? "navn" : field);
    if (text === undefined) return whole;
    return field === "spoerg" ? inner.replace(/vare=[^"]*/, () => `vare=${encodeURIComponent(text)}`) : show[field]?.(text) ?? whole;
  }).replace(/(\/\*gaver\*\/)([\s\S]*?)(\/\*slut\*\/)/, (whole, a, json, b) => {
    try {
      const list = JSON.parse(json).map((g) => ({ ...g, navn: textOf(g.id, "navn") ?? g.navn, foto: all[g.id]?.foto ? url(all[g.id]) : g.foto }));
      for (const v of c.list) if (v.ny && v.gruppe === "froegaver" && all[v.id].foto) list.push({ id: v.id, navn: textOf(v.id, "navn"), foto: url(all[v.id]) });
      return a + JSON.stringify(list).replace(/</g, "\\u003c") + b;
    } catch { return whole; }
  });
}
const PAGES = /^\/(?:(?:no|sv|fi|en)\/)?(?:(?:krydderurter|groentsager|blomster|blandinger|specialiteter|froeposer|froegaver|priser|kundecases|kontakt|froefabrik|forhandler\/(?:login|opret|adgangskode))\/)?$/;
// Siden for en ny frøkategori. Skabelonen er bygget ud fra de andre frøsider.
function seedPage(k, c, lang, all, admin) {
  const T = switcher(addresses(kategoriside, `/${k.kat}/`, lang), `/${k.kat}/`, lang), html = lang === "da" ? T : translateHtml(T, lang, ordbog[lang]);
  const fill = { 1: esc(katName(k, all, lang)), 2: lines(textIn(all[k.id], lang, "tekst")), 3: picture(k, c, all), 4: k.kat };
  // I beskrivelsen til søgemaskiner må der ikke stå <br>
  return applyEdits(html.replace(/(<meta name="description" content=")%%2%%/, (_, a) => a + esc(textIn(all[k.id], lang, "tekst").replace(/\n/g, " "))).replace(/<!--nye:vare:%%4%%-->/, `<!--nye:vare:${k.kat}-->`).replace(/%%([1-4])%%/g, (_, n) => fill[n]), lang, all, k.kat, admin);
}
// Listen til søgningen på siden: { n: navn, s: sort, k: kategori, nr, f: foto, t: andre ord, der kan søges på, u: adresse }. Kun det, der også står på de åbne sider.
export async function searchList(env, lang) {
  const all = await load(env).then((x) => x.all).catch((err) => { console.error("search edits failed", err?.message); return {}; });
  const c = catalogue(all), P = prefix(lang), T = lang === "da" ? (s) => s : translator(ordbog[lang], lang), names = new Map(c.kats.map((k) => [k.kat, k.ny ? katName(k, all, lang) : T(KATEGORIER[k.kat])]));
  const text = (v, f) => textIn(all[v.id], lang, f) ?? (v[f] ? T(v[f]) : "");
  const own = c.kats.filter((k) => k.ny && c.in(k.kat).length).map((k) => ({ n: names.get(k.kat), t: textIn(all[k.id], lang, "tekst"), f: picture(k, c, all), u: k.gruppe === "froeposer" ? `${P}/${k.kat}/` : `${P}/froegaver/#${k.kat}` }));
  const products = c.list.filter((v) => v.kat !== "kundecases" || !v.ny || all[v.id].foto).map((v) => {
    const page = v.gruppe === "froegaver" ? "froegaver" : v.kat, nr = number(v);
    return { n: text(v, "navn"), s: text(v, "sort") || undefined, k: names.get(v.kat), nr: nr || undefined, f: all[v.id]?.foto ? `/img/vare/${all[v.id].foto}` : v.foto || undefined, t: [text(v, "tekst"), lang === "da" ? "" : danish(all[v.id], v, "navn")].filter(Boolean).join(" ") || undefined, u: `${P}/${page}/#${v.id}` };
  });
  return [...sider[lang].map((x) => ({ ...x, u: P + x.u })), ...own, ...products];
}
// Menuen på siderne bag login
export const menu = async (html, env, lang, admin) => {
  try { const { all } = await load(env); return insert(html, catalogue(all), lang, all, undefined, admin); }
  catch (err) { console.error("menu failed", err?.message); return html; }
};
// Databasen spørges kun, når der er en login-cookie
const isAdmin = async (request, env) => hasSession(request) && (await currentUser(request, env).catch(() => null))?.role === "admin";
// Frøene til designværktøjet. hires: fotos i høj opløsning efter produkt. Selve det store foto må kun sendes til admin.
export async function seedList(env) {
  const [{ all }, files] = await Promise.all([load(env), photos(env)]), c = catalogue(all), hires = {};
  for (const p of files) { const v = c.of(p); if (v?.gruppe === "froeposer" && !p.blind && p.type !== "eps") (hires[v.id] ||= []).push({ id: p.id, navn: p.name, b: p.w, h: p.h }); }
  return { hires, list: c.list.filter((v) => v.gruppe === "froeposer").map((v) => { const x = view(v, all[v.id], "da"); return { id: v.id, nr: number(v), navn: x.navn, sort: x.sort, kat: katName(c.kat(v.kat), all, "da"), foto: x.foto }; }) };
}
export async function publicPage(request, env, url) {
  const photoId = url.pathname.match(/^\/img\/vare\/([^/]+)$/)?.[1];
  if (photoId) {
    const file = WEB.test(photoId) && (await env.ARKIV.get(`vare/${photoId}`));
    if (!file) return new Response("Not Found", { status: 404 });
    return new Response(file.body, { headers: { "Content-Type": "image/jpeg", "Content-Length": String(file.size), "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
  }
  const lang = langOf(request), own = url.pathname.slice(prefix(lang).length).match(/^\/([a-z0-9-]+)(\/?)$/);
  if (["GET", "HEAD"].includes(request.method) && own && !optaget.includes(own[1])) {
    const all = await load(env).then((x) => x.all).catch(() => ({})), c = catalogue(all), k = c.kat(own[1]);
    if (k?.ny && k.gruppe === "froeposer" && c.in(k.kat).length) {
      if (!own[2]) return new Response(null, { status: 307, headers: { Location: `${url.pathname}/${url.search}` } });
      return new Response(seedPage(k, c, lang, all, await isAdmin(request, env)), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
  }
  if (request.method !== "GET" || !PAGES.test(url.pathname)) return env.ASSETS.fetch(request);
  // Kan rettelserne ikke læses, vises siden, som den er bygget
  const [answer, admin, all] = await Promise.all([env.ASSETS.fetch(request), isAdmin(request, env), load(env).then((x) => x.all).catch((err) => { console.error("product edits failed", err?.message); return {}; })]);
  if (answer.status !== 200 || (!admin && !Object.keys(all).length)) return answer;
  const headers = new Headers(answer.headers);
  for (const h of ["ETag", "Content-Length", "Content-Encoding", "Last-Modified"]) headers.delete(h);
  return new Response(applyEdits(await answer.text(), lang, all, undefined, admin), { headers });
}

// ---- Fotoarkivet bag login ----
const view = (v, e, lang) => ({
  ...Object.fromEntries(fieldsOf(v).map((f) => [f, textIn(e, lang, f) ?? v[f] ?? ""])),
  foto: e?.foto ? `/img/vare/${e.foto}` : v.foto || "",
  b: e?.foto ? e.b : v.b, h: e?.foto ? e.h : v.h,
});
const css = `<style>.arkiv{list-style:none;margin:20px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:20px}.arkiv .kort{padding:14px 14px 18px}.arkiv a.kort{display:block;height:100%;text-decoration:none}.arkiv h3{margin:14px 6px 2px;overflow-wrap:anywhere}.arkiv p{margin:0 6px;font-size:15px;color:#4A5D50;overflow-wrap:anywhere}.arkiv img,.tom{display:block;width:100%;aspect-ratio:4/3;object-fit:contain;background:#EEF2EA;border-radius:16px}.sti{font-size:15px;margin:0 0 24px}.antal{display:inline-block;margin-top:8px;font-size:13px;font-weight:600;padding:2px 10px;border-radius:999px;background:#DCE6D6;color:#2F5A3E}
.produkt{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:24px;align-items:start}@media(max-width:820px){.produkt{grid-template-columns:minmax(0,1fr)}}.produkt .stort{display:block;width:100%;max-height:420px;object-fit:contain;border-radius:16px;background:#EEF2EA}
.ret label{display:block;font-weight:600;font-size:16px;margin:0 0 14px}.ret input:not([type=file],[type=checkbox],[type=radio]),.ret textarea,.ret select{display:block;box-sizing:border-box;width:100%;margin-top:6px;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:11px 14px;font:inherit;font-weight:400}.ret input[type=file]{font:inherit;max-width:100%}.ret fieldset{border:none;border-top:1px solid #DCE6D6;margin:0;padding:16px 0 4px;min-width:0}.ret legend{float:left;width:100%;font-weight:700;padding:0;margin-bottom:10px}.ret legend+*{clear:both}.ret summary,.arkiv summary{cursor:pointer;font-weight:600}.ret label.kryds{display:flex;gap:10px;align-items:center;font-weight:400}.kryds input{width:20px;height:20px;flex:none;margin:0}.slip{border:2px dashed #7C8F80;border-radius:20px;padding:20px}.slip p{margin:0 0 10px;font-weight:600}.over,.over .slip{background:#DCE6D6}.arkiv .fil{display:flex;align-items:center;justify-content:center;font-weight:700;font-size:22px;color:#2F5A3E}.mangler,.harfoto{display:inline-block;background:#B3401A;color:#FFFFFF;font-weight:700;font-size:14px;line-height:1.3;padding:4px 12px;border-radius:999px}.harfoto{background:#DCE6D6;color:#2F5A3E}.kort.tomt{box-shadow:inset 0 0 0 3px #B3401A;position:relative}.arkiv .mangler{position:absolute;top:22px;left:22px;z-index:1}.nyt{max-width:720px;margin-top:24px}.nyt form{margin-top:18px}.nyt summary{font-size:19px}#log{margin:14px 0 0;padding-left:20px}</style>`;
// Opløsningen på et foto, kun til admin. Trykbredden på de tre poser kræver 448, 654 og 774 punkter ved 210 DPI.
const size = (title, p) => p?.type === "eps" && !p.w ? `<p>${title}: EPS-fil</p>` : `<p>${p?.w || p?.b ? `${title}: ${p.w || p.b} x ${p.h} pixels` : `${title}: ukendt størrelse`}</p>`;
const enough = (w) => `<p><strong>${w >= 774 ? "Stort nok til alle tre poser" : w >= 654 ? "Stort nok til poser op til 87,09 x 127 mm" : w >= 448 ? "Stort nok til posen på 62,09 x 79 mm" : "For lille til tryk på frøposer"}</strong></p>`;
function quality(x, own, seeds) {
  const best = Math.max(0, x.b || 0, ...own.map((p) => p.w || 0));
  return `${x.foto ? size("På hjemmesiden", x) : ""}${own.length ? own.toSorted((a, b) => b.w - a.w).map((p) => size("Høj opløsning", p)).join("") : ""}${seeds && best ? enough(best) : ""}`;
}
const files = (list, admin, back) => `<ul class="arkiv">${list.map((p) => `<li class="kort">${p.blind ? `<span class="tom fil">${p.type.toUpperCase()}</span>` : `<img src="/forhandler/foto/lille/${p.id}" alt="${esc(p.name)}" loading="lazy">`}<h3>${esc(p.name)}</h3><p>${p.w ? `${p.w} x ${p.h} pixels · ` : ""}${mb(p.size)}</p><p style="margin-top: 10px"><a href="/forhandler/foto/${p.id}" download style="font-weight: 600">Hent foto</a></p>${p.type === "tif" || p.type === "eps" ? `<p><span>Filtype:</span> ${p.type.toUpperCase().replace("TIF", "TIFF")}</p>` : ""}${admin && back && !p.blind && p.type !== "eps" ? `<p><button class="let" type="button" data-brug="${p.id}">Brug på hjemmesiden</button></p>` : ""}${admin ? `<details style="margin: 4px 6px 0"><summary>Slet</summary><form action="/api/arkiv/slet" method="post"><input type="hidden" name="id" value="${p.id}"><input type="hidden" name="tilbage" value="${back || `${ROOT}andre/`}"><button class="let" type="submit">Ja, slet fotoet</button></form></details>` : ""}</li>`).join("")}</ul>`;
const NOTES = {
  gemt: "Det er gemt, og hjemmesiden er opdateret.",
  oversat: "Det er gemt og oversat til svensk, norsk, finsk og engelsk. Hjemmesiden er opdateret.",
  venter: "Det er gemt, men nogle af teksterne kunne ikke oversættes lige nu. Tryk på Oversæt igen om lidt.",
  kvote: "Det er gemt, men dagens gratis oversættelser er brugt. Tryk på Oversæt igen i morgen.",
  oprettet: "Produktet er oprettet og oversat. Læg et foto op, så er det klar.",
  katoprettet: "Kategorien er oprettet og oversat. Opret et produkt i den, så kommer den frem på hjemmesiden.",
  foto: "Fotoet på hjemmesiden er skiftet.",
  nulstillet: "Produktet har fået sin oprindelige tekst og sit oprindelige foto tilbage.",
  slettet: "Produktet er slettet. Har det fotos i høj opløsning, ligger de nu under Andre fotos.",
  katslettet: "Kategorien er slettet.",
  findes: "Varenummeret findes allerede. Produktet blev ikke oprettet.",
  mangler: "Skriv et navn.",
  ikketom: "Der er stadig produkter i kategorien. Slet dem først.",
};
const note = (code) => (Object.hasOwn(NOTES, code) ? `<p class="svar${["findes", "mangler", "ikketom"].includes(code) ? " fejl" : ""}" role="status">${NOTES[code]}</p>` : "");
const count = (n) => (n ? `<span class="antal">${n === 1 ? "1 foto i høj opløsning" : `${n} fotos i høj opløsning`}</span>` : "");
const script = (id = "") => `<script type="module" src="/js/filer.js" data-vare="${id}"></script>`;

const form = (id, action, body, extra = "") => `<form action="/api/varer" method="post"${extra}><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="handling" value="${action}">${body}</form>`;
const input = (f, l, value, required) => `<label><span>${LABEL[f]}</span>${f === "tekst" ? `<textarea name="${f}_${l}" rows="4" maxlength="${LIMIT[f]}">${esc(value)}</textarea>` : `<input name="${f}_${l}" maxlength="${LIMIT[f]}" value="${esc(value)}"${required ? " required" : ""}>`}</label>`;
const marks = (v) => `<label><span>Økologi</span><select name="oeko"><option value="">Ikke økologisk</option><option value="ogsaa"${v.oeko === "ogsaa" ? " selected" : ""}>Fås også økologisk</option><option value="kun"${v.oeko === "kun" ? " selected" : ""}>Økologisk</option></select></label><input type="hidden" name="maerker" value="1"><label class="kryds"><input type="checkbox" name="plantepas" value="1"${v.plantepas ? " checked" : ""}><span>Kræver plantepas</span></label>`;
const AUTO = `<p style="margin: 0 0 16px; color: #3A4D40">Skriv på dansk. Teksten bliver oversat til svensk, norsk, finsk og engelsk, når du gemmer.</p>`;
const WAIT = ' data-oversaet';
const create = (title, id, action, body, button) => `<details class="kort ret nyt"><summary>${title}</summary>${form(id, action, `${AUTO}${body}<button class="knap" type="submit">${button}</button>`, WAIT)}</details>`;

// Kun til admin: produkter uden fotos i høj opløsning
const lacking = (c, list) => { const has = new Set(list.map((p) => c.of(p)?.id)); return c.list.filter((v) => !has.has(v.id)); };
const LACK = `<span class="mangler">Mangler høj opløsning</span>`;
const card = (v, c, list, all, lang, admin) => {
  const x = view(v, all[v.id], lang), own = list.filter((p) => c.of(p) === v), lack = admin && !own.length;
  return `<li><a class="kort${lack ? " tomt" : ""}" href="${href(v)}">${lack ? LACK : ""}${x.foto ? `<img src="${esc(x.foto)}" alt="" loading="lazy">` : `<span class="tom"></span>`}<h3>${esc(x.navn)}</h3>${x.sort ? `<p>${esc(x.sort)}</p>` : ""}${number(v) ? `<p>Varenr. ${esc(number(v))}</p>` : ""}${admin ? quality(x, own, v.gruppe === "froeposer") : `<p>${count(own.length)}</p>`}</a></li>`;
};
function lackingPage(user, list, all, lang) {
  const c = catalogue(all), miss = lacking(c, list), part = (k) => {
    const own = miss.filter((v) => v.kat === k.kat);
    return own.length ? `<section id="${k.kat}"><h2><span>${esc(katName(k, all, lang))}</span>: <span>${own.length} mangler</span></h2><ul class="arkiv">${own.map((v) => card(v, c, list, all, lang, true)).join("\n")}</ul></section>` : "";
  };
  return page(user, `${ROOT}mangler/`, "Mangler høj opløsning", miss.length ? "Vælg et produkt for at lægge et foto op i høj opløsning. Så forsvinder det fra listen." : "Alle produkter har et foto i høj opløsning.", `${css}<nav class="sti" aria-label="Fotoarkiv"><a href="${ROOT}">Fotoarkiv</a> / <span>Mangler høj opløsning</span></nav>${c.kats.map(part).join("\n")}`);
}

export function archiveFront(user, list, all = {}, lang = "da", code) {
  const c = catalogue(all), admin = user.role === "admin", other = list.filter((p) => !c.of(p)).length, miss = admin ? lacking(c, list) : [];
  const tile = (k) => {
    const n = c.in(k.kat).length, none = miss.filter((v) => v.kat === k.kat).length;
    return `<a class="kort" href="${ROOT}${k.kat}/" style="text-decoration: none"><h3>${esc(katName(k, all, lang))}</h3><p style="margin: 0; color: #3A4D40">${k.kat === "kundecases" ? "Frøposer, vi har lavet" : n === 1 ? "1 produkt" : `${n} produkter`}</p>${count(list.filter((p) => c.of(p)?.kat === k.kat).length)}${none ? `<p style="margin: 8px 0 0"><span class="mangler">${none} mangler høj opløsning</span></p>` : admin && n ? `<p style="margin: 8px 0 0"><span class="harfoto">Alle har høj opløsning</span></p>` : ""}</a>`;
  };
  // Kunder ser ikke tomme kategorier
  const tiles = (...groups) => `<div class="gitter" style="margin-top: 20px">${groups.flatMap((g) => c.kats.filter((k) => k.gruppe === g && (admin || !k.ny || c.in(k.kat).length))).map(tile).join("\n")}</div>`;
  return page(user, ROOT, "Fotoarkiv", "Find tekster og fotos til vores produkter. Fotos i høj opløsning må I hente og bruge i jeres egen markedsføring.", `${css}${note(code)}${miss.length ? `<div class="kort tomt" style="max-width: 720px; margin-bottom: 32px"><h3>${miss.length} af ${c.list.length} produkter mangler et foto i høj opløsning</h3><a class="knap" href="${ROOT}mangler/">Se alle, der mangler</a></div>` : ""}<h2 style="margin-top: 0">Frøgaver</h2>${tiles("froegaver")}
<h2>Frøposer</h2>${tiles("froeposer", "kundecases")}
${other ? `<h2>Andre fotos</h2><div class="gitter" style="margin-top: 20px"><a class="kort" href="${ROOT}andre/" style="text-decoration: none"><h3>Andre fotos</h3>${count(other)}</a></div>` : ""}
${admin ? `${create("Opret ny kategori", "", "opretkategori", `<label><span>Hører til under</span><select name="gruppe"><option value="froeposer">Frøposer</option><option value="froegaver">Frøgaver</option></select></label>${input("navn", "da", "", true)}${input("tekst", "da", "")}`, "Opret kategori")}<p style="max-width: 720px">Et nyt produkt opretter du inde i den kategori, det hører til.</p>${script()}` : ""}`, { script: admin ? "filer" : undefined });
}
const trail = (k, all, lang, last) => `<nav class="sti" aria-label="Fotoarkiv"><a href="${ROOT}">Fotoarkiv</a> / ${!k || k.kat === "froegaver" ? "" : `<span>${k.gruppe === "froegaver" ? "Frøgaver" : "Frøposer"}</span> / `}${last ? `<a href="${ROOT}${k.kat}/">${esc(katName(k, all, lang))}</a>` : `<span>${k ? esc(katName(k, all, lang)) : "Andre fotos"}</span>`}</nav>`;

// Teksten på et sprog, som den er bygget. Nye produkter har ingen.
const original = (v, f, lang) => (v.ny ? undefined : lang === "da" || !v[f] ? v[f] || "" : translator(ordbog[lang], lang)(v[f]));
// Felterne til at rette et produkt eller en kategori
function editor(v, e) {
  const set = (l) => `<fieldset><legend>${LANGS[l][0]}</legend><div>${fieldsOf(v).map((f) => input(f, l, e?.tekst?.[l]?.[f] ?? original(v, f, l) ?? "", f === "navn" && l === "da")).join("")}</div></fieldset>`;
  const waiting = OTHERS.filter((l) => e?.venter?.[l]);
  const hint = v.kat === "kundecases" ? "" : `<p style="margin: 0 0 14px; color: #3A4D40">Ret kun her, hvis en oversættelse skal være anderledes. Din rettelse bliver stående, til du ændrer den danske tekst i samme felt. Så bliver feltet oversat igen.</p>`;
  return `${waiting.length ? `<div style="background: #F6E3B0; border-radius: 16px; padding: 14px 18px; margin: 0 0 18px"><p style="margin: 0 0 10px"><span>Mangler at blive oversat:</span> <strong>${waiting.map((l) => LANGS[l][0]).join(", ")}</strong></p>${form(v.id, "oversaet", `<button class="knap" type="submit">Oversæt igen</button>`, WAIT)}</div>` : ""}
${form(v.id, "gem", `${v.kat === "kundecases" ? "" : AUTO}${set("da")}${v.ny && !v.kategori && v.gruppe === "froeposer" ? marks(v) : ""}<details style="margin: 6px 0 18px"><summary>De andre sprog</summary><div style="margin-top: 14px">${hint}${OTHERS.map(set).join("")}</div></details><button class="knap" type="submit">Gem</button>`, WAIT)}`;
}
const webPhoto = `<div class="ret" style="margin-top: 18px"><label>Skift foto på hjemmesiden<span style="display: block; font-weight: 400; margin-top: 4px">Træk et foto herover, eller vælg det her</span><input id="webfoto" type="file" accept=".jpg,.jpeg,.png,.webp,.tif,.tiff" style="display: block; margin-top: 8px"></label></div>`;

export function categoryPage(user, kat, list, all, lang, code) {
  const admin = user.role === "admin", c = catalogue(all);
  if (kat === "andre") {
    const loose = list.filter((p) => !c.of(p));
    return page(user, `${ROOT}andre/`, "Andre fotos", "Fotos, der ikke hører til et bestemt produkt.", `${css}${trail()}${loose.length ? files(loose, admin) : "<p>Der er ikke lagt fotos op endnu.</p>"}`);
  }
  const k = c.kat(kat), own = c.in(kat), e = all[k.id];
  const fields = k.gruppe === "froegaver" ? input("navn", "da", "", true) + input("tekst", "da", "")
    : kat === "kundecases" ? input("navn", "da", "", true)
      : `<label><span>Varenummer</span><input name="nr" maxlength="20" placeholder="B12345"></label>${["navn", "sort", "maal", "tekst"].map((f) => input(f, "da", "", f === "navn")).join("")}${marks({})}`;
  const manage = !admin ? "" : `${k.ny ? `<details class="kort ret nyt"${e?.venter ? " open" : ""}><summary>Ret kategorien</summary><div style="margin-top: 18px">${editor(k, e)}</div>${webPhoto}<ul id="log" role="status"></ul></details>
<details class="kort ret nyt"><summary>Slet kategorien</summary>${own.length ? "<p>Der er stadig produkter i kategorien. Slet dem først.</p>" : form(k.id, "slet", `<button class="let" type="submit">Ja, slet kategorien</button>`)}</details>` : ""}
${script(k.id)}`;
  return page(user, `${ROOT}${kat}/`, katName(k, all, lang), admin ? "Vælg et produkt for at rette tekst og foto eller lægge fotos op i høj opløsning." : "Vælg et produkt for at se teksten og hente fotos i høj opløsning.", `${css}${note(code)}${trail(k, all, lang)}${admin && lacking(c, list).some((v) => v.kat === kat) ? `<p style="margin: 0 0 20px"><span class="mangler">${lacking(c, list).filter((v) => v.kat === kat).length} af ${own.length} mangler høj opløsning</span> <a href="${ROOT}mangler/#${kat}" style="font-weight: 600; margin-left: 8px">Vis kun dem, der mangler</a></p>` : ""}${admin ? create("Opret nyt produkt", kat, "opret", fields, "Opret produkt") : ""}${own.length ? `<ul class="arkiv">${own.map((v) => card(v, c, list, all, lang, admin)).join("\n")}</ul>` : '<p style="margin: 24px 0 0">Der er ingen produkter endnu. Kategorien kommer først frem på hjemmesiden, når der er et produkt i den.</p>'}${manage}`, { script: admin ? "filer" : undefined });
}
export function productPage(user, v, list, all, lang, code) {
  const admin = user.role === "admin", c = catalogue(all), edit = all[v.id], x = view(v, edit, lang), mine = list.filter((p) => c.of(p)?.id === v.id), nr = number(v);
  const remove = v.ny ? `<details style="margin-top: 20px"><summary>Slet produktet</summary><p>Produktet forsvinder fra hjemmesiden og fotoarkivet. Det kan ikke fortrydes.</p>${form(v.id, "slet", `<button class="let" type="submit">Ja, slet produktet</button>`)}</details>`
    : edit ? `<details style="margin-top: 20px"><summary>Gå tilbage til det oprindelige</summary><p>Dine rettelser af tekst og foto på produktet bliver slettet. Fotos i høj opløsning bliver liggende.</p>${form(v.id, "nulstil", `<button class="let" type="submit">Ja, brug det oprindelige</button>`)}</details>` : "";
  return page(user, href(v), x.navn, x.sort ? esc(x.sort) : "", `${css}${note(code)}${trail(c.kat(v.kat), all, lang, true)}
<div class="produkt"><div class="kort">${x.foto ? `<img class="stort" src="${esc(x.foto)}" alt="">` : "<p>Foto er på vej</p>"}${admin && x.foto ? size("På hjemmesiden", x) : ""}${admin && v.kat === "kundecases" && !x.foto ? "<p>Kundecasen kommer først frem på hjemmesiden, når den har et foto.</p>" : ""}${admin ? webPhoto : ""}</div>
<div class="kort">${admin ? `<div class="ret"><h3>Ret teksten på hjemmesiden</h3>${nr ? `<p>Varenr. ${esc(nr)}</p>` : ""}${editor(v, edit)}
${remove}</div>` : `${x.tekst ? `<p style="margin: 0 0 12px">${lines(x.tekst)}</p>` : ""}<p style="margin: 0; color: #3A4D40">${x.maal ? `<span>${esc(x.maal)}</span><br>` : ""}${nr ? `Varenr. ${esc(nr)}` : ""}</p>`}</div></div>
<h2>Fotos i høj opløsning</h2>${admin && !mine.length ? `<p>${LACK}</p>` : mine.length ? files(mine, admin, href(v)) : "<p>Der er ikke lagt fotos op endnu.</p>"}
${admin ? `<div class="kort ret" style="max-width: 720px; margin-top: 24px"><h3>Læg fotos op i høj opløsning</h3><p style="margin: 0 0 14px; color: #3A4D40">JPG, PNG, WebP, TIFF eller EPS, højst 500 MB pr. fil. Kunder med login kan hente dem til eget brug.</p><div class="slip"><p>Træk fotos herover, eller vælg dem her</p><input id="storfoto" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,.eps" aria-label="Vælg fotos i høj opløsning"></div><ul id="log" role="status"></ul></div>
${script(v.id.toLowerCase())}` : ""}`, { script: admin ? "filer" : undefined });
}

export async function archive(user, env, url, path, lang) {
  const [hit, kat, id] = path.match(/^\/forhandler\/fotoarkiv\/(?:([a-z0-9-]+)\/(?:([a-z0-9-]+)\/)?)?$/) || [];
  if (!hit) return notFound(user);
  const [list, { all }] = await Promise.all([photos(env), load(env)]), c = catalogue(all), code = url.searchParams.get("svar");
  if (!kat) return archiveFront(user, list, all, lang, code);
  if (kat === "mangler" && !id && user.role === "admin") return lackingPage(user, list, all, lang);
  if (kat !== "andre" && !c.kat(kat)) return notFound(user);
  if (!id) return categoryPage(user, kat, list, all, lang, code);
  const v = c.in(kat).find((x) => x.id.toLowerCase() === id);
  return v ? productPage(user, v, list, all, lang, code) : notFound(user);
}

const dropPhoto = (env, name) => (name ? env.ARKIV.delete(`vare/${name}`) : null);
const clean = (f, s) => (f === "tekst" ? String(s).replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]+/gu, " ") : String(s).replace(/[\p{Cc}\u2028\u2029]+/gu, " ")).trim().slice(0, LIMIT[f]);
// Retter ét felt i e. Er teksten den oprindelige, gemmes den ikke.
function put(e, v, l, f, value) {
  const words = ((e.tekst ||= {})[l] ||= {});
  if (value === original(v, f, l)) delete words[f]; else words[f] = value;
  if (!Object.keys(words).length) delete e.tekst[l];
  if (!Object.keys(e.tekst).length) delete e.tekst;
}
function wait(e, l, f, on) {
  const rest = (e.venter?.[l] || []).filter((x) => x !== f);
  if (on) rest.push(f);
  if (rest.length) (e.venter ||= {})[l] = rest; else if (e.venter) delete e.venter[l];
  if (e.venter && !Object.keys(e.venter).length) delete e.venter;
}
const danish = (e, v, f) => e?.tekst?.da?.[f] ?? original(v, f, "da") ?? "";
// Den danske tekst i feltet er ny: de andre sprog skal følge med
function follow(e, v, l, f) {
  const da = danish(e, v, f);
  if (da && v.kat !== "kundecases") return wait(e, l, f, true);
  put(e, v, l, f, da); // kundens navn er ens på alle sprog, og en slettet tekst skal også slettes på dem
  wait(e, l, f, false);
}
// Oversætter det, der venter, og gemmer det. Svarer med koden til beskeden.
async function translate(env, v) {
  const e = (await load(env)).all[v.id];
  if (!e?.venter) return "gemt";
  const wanted = Object.fromEntries(Object.entries(e.venter).map(([l, list]) => [l, Object.fromEntries(list.map((f) => [f, danish(e, v, f)]))]));
  const { texts, limit } = await oversaet(env, wanted);
  let left = false;
  await change(env, v, (now) => {
    for (const [l, fields] of Object.entries(texts)) for (const [f, value] of Object.entries(fields)) {
      // Er der rettet igen imens, bruges oversættelsen ikke
      if (!now.venter?.[l]?.includes(f) || danish(now, v, f) !== wanted[l][f]) continue;
      put(now, v, l, f, value.slice(0, LIMIT[f]));
      wait(now, l, f, false);
    }
    left = Boolean(now.venter);
    return now;
  });
  return !left ? "oversat" : limit ? "kvote" : "venter";
}

const marksOf = (data) => ({ oeko: ["ogsaa", "kun"].includes(data.oeko) ? data.oeko : undefined, plantepas: data.plantepas ? 1 : undefined });
async function createNew(request, env, data) {
  const isKat = data.handling === "opretkategori", kat = String(data.id || ""), navn = clean("navn", data.navn_da || "");
  const at = isKat ? ROOT : `${ROOT}${kat}/`, no = (code) => go(request, `${at}?svar=${code}`);
  const nr = isKat ? "" : String(data.nr || "").replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 20);
  let v, problem;
  await changeAll(env, (all) => {
    const c = catalogue(all), parent = isKat ? null : c.kat(kat);
    v = null;
    problem = !isKat && !parent ? "" : !slug(navn) ? "mangler" : undefined;
    if (problem !== undefined) return false;
    let id;
    if (isKat) {
      const free = (s) => !optaget.includes(s) && !c.kat(s), name = slug(navn);
      const gruppe = data.gruppe === "froegaver" ? "froegaver" : "froeposer";
      id = [name, `${name}-${gruppe === "froegaver" ? "gaver" : "froe"}`].find(free);
      for (let n = 2; !id; n++) if (free(`${name}-${n}`)) id = `${name}-${n}`;
      v = { id: `kat-${id}`, kat: id, gruppe, kategori: true, ny: true };
      all[v.id] = { kategori: gruppe };
    } else {
      // "kat-" er forbeholdt kategorierne
      const name = slug(nr || navn).replace(/^kat-/, "p-kat-");
      const free = (s) => !Object.keys(all).some((x) => x.toLowerCase() === s) && !c.byId(s);
      if (nr && (!name || !free(name))) { problem = "findes"; return false; }
      for (let n = 1; !id; n++) { const s = n > 1 ? `${name}-${n}` : name; if (free(s)) id = s; }
      v = { id, kat, gruppe: parent.gruppe, ny: true };
      all[id] = { ny: kat, ...(parent.gruppe === "froeposer" ? { nr: nr || undefined, ...marksOf(data) } : {}) };
    }
    const e = all[v.id];
    for (const f of fieldsOf(v)) {
      const text = clean(f, data[`${f}_da`] || "");
      if (text) put(e, v, "da", f, text);
    }
    for (const f of fieldsOf(v)) if (danish(e, v, f)) for (const l of OTHERS) follow(e, v, l, f);
  });
  if (!v) return no(problem);
  const code = await translate(env, v);
  return go(request, `${href(v)}?svar=${["gemt", "oversat"].includes(code) ? (isKat ? "katoprettet" : "oprettet") : code}`);
}

export async function changeProduct(request, env) {
  const data = Object.fromEntries(await request.formData());
  if (["opret", "opretkategori"].includes(data.handling)) return createNew(request, env, data);
  const { all } = await load(env), c = catalogue(all), v = c.byId(String(data.id || "").toLowerCase());
  if (!v) return go(request, ROOT);
  const back = (code, path = href(v)) => go(request, `${path}?svar=${code}`);
  if (data.handling === "slet") {
    if (!v.ny) return go(request, href(v));
    let old, full = false;
    await changeAll(env, (now) => {
      full = v.kategori && catalogue(now).in(v.kat).length > 0;
      if (full || !now[v.id]) return false;
      old = now[v.id].foto;
      delete now[v.id];
    });
    if (full) return back("ikketom");
    await dropPhoto(env, old);
    return v.kategori ? back("katslettet", ROOT) : back("slettet", `${ROOT}${v.kat}/`);
  }
  if (data.handling === "nulstil") {
    if (v.ny) return go(request, href(v));
    let old;
    await change(env, v, (e) => { old = e.foto; return null; });
    await dropPhoto(env, old);
    return back("nulstillet");
  }
  if (data.handling === "oversaet") return back(await translate(env, v));
  if (data.handling !== "gem") return go(request, href(v));
  await change(env, v, (e) => {
    const shown = (l, f) => e.tekst?.[l]?.[f] ?? original(v, f, l) ?? "";
    // Et tomt navn ændrer ikke et nyt produkt og giver ellers det oprindelige tilbage
    const given = (l, f) => {
      const raw = data[`${f}_${l}`];
      if (raw === undefined) return shown(l, f);
      const text = clean(f, raw);
      return text || f !== "navn" ? text : original(v, f, l) ?? shown(l, f);
    };
    for (const f of fieldsOf(v)) {
      const before = Object.fromEntries(Object.keys(LANGS).map((l) => [l, shown(l, f)])), da = given("da", f), changed = da !== before.da;
      const typed = OTHERS.map((l) => [l, given(l, f)]);
      if (changed) put(e, v, "da", f, da);
      for (const [l, text] of typed) {
        // Det, admin selv retter, vinder. Ellers følger sproget med, når den danske tekst er ny.
        if (text !== before[l]) { put(e, v, l, f, text); wait(e, l, f, false); } else if (changed) follow(e, v, l, f);
      }
    }
    if (v.ny && data.maerker) for (const [key, value] of Object.entries(marksOf(data))) if (value) e[key] = value; else delete e[key];
    return e;
  });
  return back(await translate(env, v));
}
// Det foto, der vises på hjemmesiden. Browseren har gjort det mindre og fjernet EXIF.
export async function storeWebPhoto(request, env, url, id, answer) {
  const v = catalogue((await load(env)).all).byId(id);
  const [b, h] = ["b", "h"].map((k) => Number(url.searchParams.get(k)));
  if (!v || ![b, h].every((n) => Number.isInteger(n) && n > 0 && n <= 2000)) return answer(400, "Filnavnet kan ikke bruges");
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > 3e6 || data[0] !== 0xff || data[1] !== 0xd8) return answer(400, "billedet kan ikke læses");
  const name = `${id}-${Date.now().toString(36)}.jpg`;
  await env.ARKIV.put(`vare/${name}`, data, { httpMetadata: { contentType: "image/jpeg" } });
  let old;
  let stored = false;
  await change(env, v, (e) => { old = e.foto; stored = true; return { ...e, foto: name, b, h }; });
  if (!stored) { await dropPhoto(env, name); return answer(400, "Filnavnet kan ikke bruges"); }
  await dropPhoto(env, old);
  return answer(200);
}

// Til scripts/build-sider.mjs, der finder tekster uden oversættelse
export function productPreviews(user, admin) {
  const list = [["terrakottapotte.jpg", ""], ["b10080.jpg", "Vækstkort, åbent"], ["b10080-x.jpg", ""], ["x.jpg", "Udvalg af frøposer"]].map(([id, name]) => ({ id, name, w: 1, h: 1, size: 1 })).concat({ id: "b10080.eps", name: "", w: 0, h: 0, size: 1, type: "eps", blind: true });
  const wait = { venter: { sv: ["navn"] } }, all = { B10080: wait, "kat-x": { kategori: "froeposer", tekst: { da: { navn: "1" } }, ...wait }, "kat-y": { kategori: "froegaver", tekst: { da: { navn: "1" } } }, z: { ny: "y", nr: "B1", oeko: "kun", tekst: { da: { navn: "1" } } }, w: { ny: "kundecases", tekst: { da: { navn: "1" } } } };
  const c = catalogue(all), v = (id) => c.byId(id), codes = Object.keys(NOTES);
  return [lackingPage(admin, list, all, "da"), lackingPage(admin, c.list.map((x) => ({ id: `${x.id}.jpg`.toLowerCase(), name: "", w: 1, h: 1, size: 1 })), all, "da"), archiveFront(admin, c.list.map((x) => ({ id: `${x.id}.jpg`.toLowerCase(), name: "", w: 1, h: 1, size: 1 })), all, "da"), archiveFront(user, list), ...codes.map((code) => archiveFront(admin, list, all, "da", code)), ...c.kats.map((k) => k.kat).concat("andre").flatMap((k) => [categoryPage(user, k, list, all, "da"), categoryPage(admin, k, [], all, "da"), ...[0, 448, 654, 774].map((w) => categoryPage(admin, k, list.map((p) => ({ ...p, w, h: w })), all, "da"))]),
    ...["b10080", "terrakottapotte", "z", "w"].flatMap((id) => [productPage(user, v(id), list, all, "da"), productPage(admin, v(id), list, all, "da")]), productPage(user, { ...v("b10080"), foto: "" }, [], {}, "da"), { html: kategoriside }];
}
