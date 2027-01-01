// Bygger undersiderne i public/: frøtyperne ud fra froetyper.json frøposer ud fra froeposer.json og priser ud fra priser.json.
// Top og bund hentes fra public/index.html, så de kun skal rettes ét sted.
// Kør: npm run build:sider
// Skriver også siderne på norsk, svensk, finsk og engelsk ud fra oversaettelser.json og melder, hvad der mangler at blive oversat.
import fs from "node:fs";
import { V, amount, caseCard, display, esc, giftCard, seedCard } from "../src/kort.js";
import { LANGS, addresses, currency, prefix, switcher, translateHtml } from "../src/oversaet.js";

const root = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
const home = read("public/index.html").replace(/\u2060/g, "");
// Bindestregen i e-mail og e-post må ikke give linjeskift. \u2060 er et usynligt tegn, der holder ordet samlet.
const keep = (html) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>|(?<=>)[^<]+/g, (part, tag) => (tag ? part : part.replace(/\b(e)-(?=mail|post)/gi, "$1\u2060-\u2060")));
const types = JSON.parse(read("scripts/froetyper.json"));
// "skjult": true tager en sort af siden uden at slette den
for (const g of types.flatMap((t) => t.grupper)) g.sorter = g.sorter.filter((s) => !s.skjult);

const between = (from, to) => {
  const a = home.indexOf(from);
  const b = home.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Fandt ikke ${from} … ${to} i index.html`);
  return home.slice(a, b + to.length);
};
const fonts = between('<link rel="preconnect"', 'rel="stylesheet">');
const top = between('<div style="background: #14251B; color: #DCE6D6; font-size: 14px">', "</header>");
const footer = between("<footer", "</footer>");

function pageHtml({ title, description, css, main }) {
  return `<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${fonts}
<style>
body{margin:0;background:#EEF2EA}h1,h2{overflow-wrap:break-word}@media(max-width:480px){html:not([lang=da]) h1{font-size:8.6vw!important}}
a{color:#14251B}a:hover{color:#2F5A3E}
${css}
</style>
</head>
<body>
<div style="font-family: 'Instrument Sans', system-ui, sans-serif; color: #14251B; background: #EEF2EA; font-size: 17px; line-height: 1.55">

${top}

${main}

${footer}

</div>
</body>
</html>
`;
}

// { "dansk tekst": { no, sv, fi, en } }. "=" betyder, at teksten er ens på alle sprog. # står for et tal.
// Teksterne i forhandlernes prisliste ligger for sig. Selve prislisten ligger kun i R2.
const priceTexts = JSON.parse(read("scripts/oversaettelser-prisliste.json"));
const table = { ...priceTexts, ...JSON.parse(read("scripts/oversaettelser.json")) };
const ordbog = Object.fromEntries(Object.keys(LANGS).filter((l) => l !== "da").map((l) => [l, Object.fromEntries(
  Object.entries(table).map(([da, v]) => [da, v === "=" ? "=" : v[l]]).filter(([, v]) => v))]));
const report = Object.fromEntries(Object.keys(ordbog).map((l) => [l, { missing: new Set(), used: new Set() }]));

// Siderne i søgningen: overskriften, et billede og al tekst i <main>
const IN_SEARCH = ["froeposer", "froegaver", "krydderurter", "groentsager", "blomster", "blandinger", "specialiteter", "priser", "froefabrik", "kundecases", "kontakt", "forhandler/opret", "forhandler/login"];
const found = Object.fromEntries(Object.keys(LANGS).map((l) => [l, []]));
function searchable(lang, slug, html) {
  const main = html.match(/<main[\s\S]*<\/main>/)[0].replace(/<(script|style|nav)\b[\s\S]*?<\/\1>/g, "");
  const plain = (s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&shy;|\u2060/g, "").replace(/\s+/g, " ").trim();
  // Produkterne står for sig i søgningen, så fra de sider tages kun toppen
  const body = /class="(grid|gaver)"|data-cases/.test(main) && slug !== "froeposer" ? main.slice(0, main.search(/<ul class="(grid|gaver)"|<div data-cases/)) : main;
  found[lang].push({ n: plain(main.match(/<h1[\s\S]*?<\/h1>/)[0]), t: [...new Set(plain(body).split(" "))].filter((w) => /\p{L}{3}/u.test(w)).join(" "), f: main.match(/<img src="(\/img\/[^"]+)"/)?.[1], u: `/${slug}/` });
}
function save(slug, html) {
  const path = slug ? `/${slug}/` : "/";
  for (const lang of Object.keys(LANGS)) {
    const dir = new URL(`public${prefix(lang)}${path}`, root);
    fs.mkdirSync(dir, { recursive: true });
    // Loginsiderne skal ikke findes i søgemaskiner
    const page = switcher(slug.startsWith("forhandler/") ? html : addresses(html, path, lang), path, lang);
    const done = keep(lang === "da" ? currency(page, "da") : translateHtml(page, lang, ordbog[lang], report[lang]));
    if (IN_SEARCH.includes(slug)) searchable(lang, slug, done);
    fs.writeFileSync(new URL("index.html", dir), done);
  }
  console.log(slug || "forside");
}
const writePage = (page) => save(page.slug, pageHtml(page));
// Rækker med både kroner og euro: {{kr||euro}}
const both = (g) => g.raekker.map(([n, ...kr], i) => [n, ...kr.map((k, j) => `{{${k}||${g.euro[i][j]}}}`)]);
const money = (kr, eur) => `{{${kr} kr.||${eur} €}}`;

const quote = (heading, text) => `<section style="background: #2F5A3E; color: #EEF2EA; border-radius: 32px; padding: 40px; margin-top: 56px; display: flex; flex-wrap: wrap; gap: 24px; align-items: center; justify-content: space-between">
<div style="flex: 1 1 320px; min-width: 0">
<h2 style="${display}; font-weight: 800; font-size: 34px; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 10px">${esc(heading)}</h2>
<p style="margin: 0; color: #DCE6D6">${esc(text)}</p>
</div>
<a href="/kontakt/?om=tilbud" style="background: #D9622B; color: #FFFFFF; text-decoration: none; font-weight: 600; padding: 16px 28px; border-radius: 999px">Få et tilbud</a>
</section>`;

const typeCss = `.tabs a{padding:11px 20px;border-radius:999px;border:1.5px solid #14251B;text-decoration:none;font-weight:600}
.tabs a[aria-current]{background:#14251B;color:#FFFFFF}
.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:20px}
.card{background:#FFFFFF;border-radius:24px;padding:14px 14px 20px}
.card{scroll-margin-top:24px}.card:target{outline:3px solid #D9622B;outline-offset:3px}
.card h3{${display};font-weight:700;font-size:21px;line-height:1.2;margin:16px 8px 4px}
.card p{margin:0 8px;color:#4A5D50;font-size:15px}
.card .nr{margin-top:8px;font-size:14px}
.maerker{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px!important}.maerker span{background:#DCE6D6;color:#2F5A3E;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px}
.card h3,.card p{overflow-wrap:break-word}
.foto{position:relative;aspect-ratio:1;border-radius:16px;overflow:hidden;background:#DCE6D6;display:flex;align-items:center;justify-content:center}
.foto:has(span){flex-direction:column;gap:10px;color:#2F5A3E;font-size:15px;font-weight:500}
.foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
@media(max-width:540px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{padding:10px 10px 16px;border-radius:20px}.card h3{font-size:18px;margin:12px 4px 4px;overflow-wrap:break-word}.card p{margin-left:4px;margin-right:4px}}@media(max-width:350px){.grid{grid-template-columns:minmax(0,1fr)}}`;

// t: { slug, titel, intro, foto, grupper }. Bruges også som skabelon til kategorier, der er oprettet i fotoarkivet.
// <!--nye:…--> er de steder, hvor Workeren sætter nye produkter og kategorier ind (src/produkter.js).
function typePage(t, description) {
  return {
    slug: t.slug,
    title: `${t.titel} – frøtyper hos Promo Seeds`,
    description,
    css: typeCss,
    main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / <a href="/#froetyper">Frøtyper</a> / ${esc(t.titel)}</nav>
<div style="display: flex; flex-wrap: wrap; gap: 32px 48px; align-items: center; margin: 20px 0 40px">
<div style="flex: 1 1 420px; min-width: 0">
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 0 0 16px">${esc(t.titel)}</h1>
<p style="font-size: 20px; max-width: 600px; margin: 0 0 28px; color: #3A4D40">${t.intro_html || `${esc(t.intro)} Vægt og antal frø er pr. pose.`}</p>
<nav class="tabs" aria-label="Frøtyper" style="display: flex; flex-wrap: wrap; gap: 10px">
${types.map((o) => `<a href="/${o.slug}/"${o === t ? ' aria-current="page"' : ""}>${esc(o.titel)}</a>`).join("\n")}<!--nye:faner-->
</nav>
</div>
<img src="${t.foto || `/img/froe/${t.slug}.webp`}" alt="" style="flex: 1 1 420px; min-width: 0; max-width: 100%; height: clamp(200px, 26vw, 320px); object-fit: cover; border-radius: 28px">
</div>
${t.grupper.map((g, i) => `${g.titel ? `<h2 style="${display}; font-weight: 800; font-size: clamp(28px, 4vw, 40px); letter-spacing: -0.03em; line-height: 1.05; margin: 56px 0 8px">${esc(g.titel)}</h2>\n<p style="margin: 0 0 24px; color: #3A4D40">${esc(g.note)}</p>` : `<h2 style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)">Sorter</h2>${g.note ? `\n<p style="margin: 0 0 24px; color: #3A4D40">${esc(g.note)}</p>` : ""}`}
<ul class="grid">
${g.sorter.map((s, n) => seedCard(s, n)).join("\n")}${i === t.grupper.length - 1 ? `<!--nye:vare:${t.slug}-->` : ""}
</ul>`).join("\n")}
${quote("Har I fundet jeres frø?", "Skriv til os med sort og varenummer, så vender vi tilbage med et tilbud.")}
</main>`,
  };
}
for (const t of types) writePage(typePage(t, `${t.intro} ${t.grupper.reduce((n, g) => n + g.sorter.length, 0)} sorter til frøposer og frøgaver.`));

const fp = JSON.parse(read("scripts/froeposer.json"));
// Alle vises på /kundecases/. /froeposer/ viser fire tilfældige.
const caseId = (e) => e.foto.split("/").pop().replace(/\.\w+$/, "");
const cases = `<div data-cases style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 20px">
${fp.eksempler.map((e) => caseCard(caseId(e), e)).join("\n")}<!--nye:vare:kundecases-->
</div>`;
const mm = (n) => String(n).replace(".", ",");
writePage({
  slug: "froeposer",
  title: "Frøposer med eget tryk – Promo Seeds",
  description: fp.intro[0],
  css: `.kort{background:#FFFFFF;border-radius:28px;padding:32px}
.kort h2{${display};font-weight:800;font-size:30px;letter-spacing:-0.02em;line-height:1.1;margin:0 0 14px}
.kort ul{margin:0;padding-left:20px}.kort li+li{margin-top:8px}
.maal{list-style:none;margin:28px 0 0!important;padding:0!important;display:flex;flex-wrap:wrap;gap:28px 48px;align-items:flex-end;justify-content:space-around}
.maal li{margin:0!important;text-align:center;font-weight:600}
.maal div{margin:0 auto 12px;background:#DCE6D6;border:1.5px solid #2F5A3E;border-top-width:8px;border-radius:4px;box-sizing:border-box}`,
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / Frøposer</nav>
<div style="display: flex; flex-wrap: wrap; gap: 32px 56px; align-items: center; margin: 20px 0 48px">
<div style="flex: 1 1 420px; min-width: 0">
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 0 0 20px">Frøposer</h1>
<p style="font-size: 20px; margin: 0 0 16px">${esc(fp.intro[0])}</p>
${fp.intro.slice(1).map((p) => `<p style="margin: 0 0 12px; color: #3A4D40">${esc(p)}</p>`).join("\n")}
</div>
<img src="/img/froeposer/top.webp" alt="Frøposer med tryk for Søstrene Grene, Skoringen og Kolumbus" width="1200" height="1058" style="flex: 1 1 480px; min-width: 0; max-width: 100%; height: auto; border-radius: 28px">
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 20px">
<section class="kort" style="grid-column: 1 / -1">
<h2>Størrelser</h2>
<p style="margin: 0">Frøposer fås i disse standardstørrelser:</p>
<ul class="maal">
${fp.stoerrelser.map(([w, h]) => `<li><div style="width: ${Math.round(w * 1.3)}px; height: ${Math.round(h * 1.3)}px"></div>${mm(w)} x ${mm(h)} mm</li>`).join("\n")}
</ul>
</section>
<section class="kort">
<h2>Trykmuligheder</h2>
<ul>
${fp.tryk.map((p) => `<li>${esc(p)}</li>`).join("\n")}
</ul>
</section>
<section class="kort">
<h2>Oplag</h2>
<p style="margin: 0">${esc(fp.oplag)}</p>
<h2 style="margin-top: 32px">Trykskabeloner</h2>
<p style="margin: 0 0 12px">Hent skabelonen til jeres størrelse som PDF:</p>
<ul>
${fp.stoerrelser.map(([w, h], i) => `<li><a href="${esc(fp.skabeloner[i])}" download style="font-weight: 600">${mm(w)} x ${mm(h)} mm</a></li>`).join("\n")}
</ul>
</section>
</div>
<section style="margin: 56px 0">
<h2 style="${display}; font-weight: 800; font-size: clamp(30px, 4vw, 44px); letter-spacing: -0.03em; line-height: 1.05; margin: 0 0 24px">Frøposer, vi har lavet</h2>
${cases}
<script>
(function () {
  // Fire tilfældige kundecases ved hvert besøg
  var kasse = document.querySelector('[data-cases]'), alle = [].slice.call(kasse.children);
  while (alle.length > 4) kasse.removeChild(alle.splice(Math.floor(Math.random() * alle.length), 1)[0]);
})();
</script>
<p style="margin: 20px 0 0; font-weight: 600"><a href="/kundecases/">Se alle kundecases →</a></p>
</section>
<section style="background: #FFFFFF; border-radius: 28px; overflow: hidden; margin-top: 20px; display: flex; flex-wrap: wrap; align-items: stretch">
<img src="/img/froeposer/urter-i-potter.webp" alt="" loading="lazy" style="flex: 1 1 480px; min-width: 0; max-width: 100%; height: 260px; object-fit: cover">
<div style="flex: 1 1 320px; min-width: 0; padding: 32px; box-sizing: border-box; align-self: center">
<h2 style="${display}; font-weight: 800; font-size: 30px; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 14px">Vælg frø til posen</h2>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 8px 20px; font-weight: 600">${types.map((o) => `<a href="/${o.slug}/">${esc(o.titel)}</a>`).join("")}<!--nye:links--></p>
</div>
</section>
<p style="margin: 24px 0 0; font-weight: 600"><a href="/priser/">Se priser på frøposer →</a></p>
${quote("Skal vi lave jeres frøpose?", "Skriv til os med størrelse, oplag og frøtype, så vender vi tilbage med et tilbud.")}
</main>`,
});

const pr = JSON.parse(read("scripts/priser.json"));
const gifts = JSON.parse(read("scripts/froegaver.json"));
const giftId = (name) => gifts.find((g) => g.navn === name)?.id;
const priceTable = (caption, heads, rows, last) => `<div class="rul" tabindex="0" role="region" aria-label="${esc(caption)}"><table>
<caption>${esc(caption)}</caption>
<thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
<tbody>
${rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("\n")}${last ? `\n<tr><th scope="row">Over 100.000</th><td colspan="${heads.length - 1}">på forespørgsel</td></tr>` : ""}
</tbody>
</table></div>`;
writePage({
  slug: "priser",
  title: "Kundepriser 2027 – Promo Seeds",
  description: "Kundepriser for 2027 på frøposer med eget tryk, urtepotter og andre frøgaver. Alle priser er uden moms.",
  css: `.kort{background:#FFFFFF;border-radius:28px;padding:32px;min-width:0;box-sizing:border-box}
.kort h3,.kort h2{${display};font-weight:800;font-size:26px;letter-spacing:-0.02em;line-height:1.15;margin:0 0 6px}
.kort p{margin:0;color:#4A5D50}
.afsnit{${display};font-weight:800;font-size:clamp(30px,4vw,44px);letter-spacing:-0.03em;line-height:1.05;margin:64px 0 10px}
.gitter{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:20px;margin-top:24px;align-items:start}
.rul{overflow-x:auto;margin-top:18px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:16px}
caption{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
th,td{padding:9px 8px;text-align:right;border-top:1px solid #DCE6D6;white-space:nowrap}
thead th{border-top:none;font-size:14px;vertical-align:bottom;line-height:1.35}thead small{display:block;font-weight:400;color:#4A5D50;font-size:13px}
th:first-child{text-align:left;padding-left:0}th:last-child,td:last-child{padding-right:0}tbody th{font-weight:500}
.fx{display:flex;flex-wrap:wrap;gap:16px 48px;margin-top:18px}.fx strong{display:block;${display};font-weight:800;font-size:40px;letter-spacing:-0.02em;line-height:1.1}
@media(max-width:540px){.kort{padding:24px 18px}table{font-size:15px}th,td{padding:9px 5px}thead th{font-size:13px;white-space:normal}thead small{font-size:12px}}`,
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / Priser</nav>
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 20px 0 16px">Kundepriser 2027</h1>
<p style="font-size: 20px; max-width: 640px; margin: 0 0 28px; color: #3A4D40">Priser på frøposer med eget tryk, urtepotter og andre frøgaver. Alle priser er pr. stk. {{i danske kroner||i euro}} og uden moms.</p>
<section class="kort" style="background: #14251B; color: #FFFFFF">
<h2>Priseksempel</h2>
<p style="color: #B9C8B4">${esc(pr.fremhaevetTekst)}</p>
<div class="fx">${pr.fremhaevet.map(([a, k]) => `<div><strong>${money(k, pr.froeposer[0].euro[pr.froeposer[0].raekker.findIndex((r) => r[0] === a)][1])}</strong>pr. stk. ved ${a} stk.</div>`).join("")}</div>
</section>

<h2 class="afsnit">Frøposer</h2>
<p style="margin: 0; color: #3A4D40">Med 4-farvet tryk på begge sider. Specialiteter og blomsterblandinger har et tillæg på {{17 øre||0,023 €}} pr. frøpose.</p>
<div class="gitter">
${pr.froeposer.map((m) => `<section class="kort"><h3>${esc(m.navn)}</h3><p>${esc(m.note)}</p>
${priceTable(`Frøposer i ${m.navn}, {{kr.||euro}} pr. stk. uden moms`, ["Antal", ...pr.stoerrelser.map(([s]) => esc(s))], both(m), true)}</section>`).join("\n")}
</div>
<p style="margin: 24px 0 0; display: flex; flex-wrap: wrap; gap: 8px 22px; font-weight: 600"><span style="font-weight: 400">Se frølisterne:</span>${types.map((o) => `<a href="/${o.slug}/">${esc(o.titel)}</a>`).join("")}<!--nye:links--></p>

<h2 class="afsnit" id="froegaver">Frøgaver</h2>
<p style="margin: 0; color: #3A4D40">Vælg fx purløg, persille, basilikum, jordbær, sommerblomster, solsikke, tallerkensmækker, forglemmigej eller juletræ. Andre sorter fås på forespørgsel. <a href="/froegaver/">Læs om frøgaverne</a>.</p>
<div class="gitter" style="grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr))">
${pr.froegaver.map((g) => `<section class="kort" style="padding: 26px 24px"><h3 style="font-size: 23px">${giftId(g.navn) ? V(giftId(g.navn), "navn", esc(g.navn)) : esc(g.navn)}</h3><p style="font-size: 15px">${esc(g.tekst)}</p>
${priceTable(`${g.navn}, {{kr.||euro}} pr. stk. uden moms`, ["Antal", "{{Kr.||Euro}} pr. stk."], both(g))}
<p style="font-size: 14px; margin-top: 14px">${esc(g.pakning)}</p></section>`).join("\n")}
</div>

<h2 class="afsnit">Over- og underlevering</h2>
<p style="margin: 0; color: #3A4D40">Ved hver produktion af frøposer kan antallet afvige fra det bestilte.</p>
<div class="kort" style="max-width: 560px; margin-top: 24px; padding-top: 14px">
${priceTable("Mulig afvigelse i antal", ["Antal frøposer", "Afvigelse"], pr.tolerance.map(([a, b]) => [a, `± ${b} %`]))}
</div>
<p style="margin: 20px 4px 0; color: #4A5D50; font-size: 15px">Alle priser er uden moms. Der er forbehold for fejl og udeladelser i priser og produktspecifikationer.</p>

<section class="kort" style="margin-top: 56px; background: #DCE6D6">
<h2>Vil I være forhandler?</h2>
<p style="color: #14251B">Ønsker I at blive forhandler af vores produkter, så <a href="/kontakt/?om=forhandler" style="font-weight: 600">skriv til os her</a>. Mailen går til info@promoseeds.flowers.</p>
</section>
${quote("Skal vi regne på jeres opgave?", "Skriv til os med størrelse, oplag og frøtype, så vender vi tilbage med et tilbud.")}
</main>`,
});

writePage({
  slug: "kontakt",
  title: "Kontakt – Promo Seeds",
  description: "Skriv til Promo Seeds om frøposer, frøgaver og andre grønne reklameprodukter.",
  css: `.felt{display:flex;flex-direction:column;gap:6px;min-width:0}
.felt label{font-weight:600;font-size:16px}
.felt input,.felt textarea{box-sizing:border-box;width:100%;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:13px 16px;font:inherit}
.felt textarea{min-height:170px;resize:vertical}
.felt input:focus-visible,.felt textarea:focus-visible,#k-form button:focus-visible{outline:3px solid #D9622B;outline-offset:2px}
#k-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:20px}
.hel{grid-column:1/-1}
#k-form button{border:none;border-radius:999px;background:#D9622B;color:#FFFFFF;font:inherit;font-weight:600;padding:16px 30px;cursor:pointer}#k-form button:disabled{opacity:.6;cursor:default}
#k-status:empty{display:none}#k-status{margin:0;padding:16px 20px;border-radius:14px;background:#DCE6D6;font-weight:500}#k-status[data-fejl]{background:#F2D9C7}
[hidden]{display:none!important}`,
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / Kontakt</nav>
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 20px 0 16px">Skriv til os</h1>
<p style="font-size: 20px; max-width: 640px; margin: 0 0 32px; color: #3A4D40">Fortæl, hvad I ønsker, så vender vi tilbage på mail.</p>
<div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start">
<div style="flex: 2 1 480px; min-width: 0; box-sizing: border-box; background: #FFFFFF; border-radius: 28px; padding: clamp(22px, 4vw, 36px)">
<form id="k-form" action="/api/kontakt" method="post">
<div class="felt"><label for="k-navn">Navn</label><input id="k-navn" name="navn" required maxlength="120" autocomplete="name"></div>
<div class="felt"><label for="k-virksomhed">Virksomhed</label><input id="k-virksomhed" name="virksomhed" required maxlength="160" autocomplete="organization"></div>
<div class="felt hel"><label for="k-email">Din e-mail</label><input id="k-email" name="email" type="email" required maxlength="254" autocomplete="email"></div>
<div class="felt hel"><label for="k-besked">Hvad ønsker I fra os?</label><textarea id="k-besked" name="besked" required maxlength="5000" placeholder="Fx størrelse, oplag, frøtype og hvornår I skal bruge det"></textarea></div>
<div aria-hidden="true" style="position: absolute; left: -9999px"><label for="k-website">Lad dette felt være tomt</label><input id="k-website" name="website" tabindex="-1" autocomplete="off"></div>
<input type="hidden" name="fra"><input type="hidden" name="om">
<div class="hel"><button type="submit">Send</button></div>
</form>
<p id="k-status" role="status"></p>
</div>
<aside style="flex: 1 1 260px; min-width: 0; box-sizing: border-box; background: #DCE6D6; border-radius: 28px; padding: 32px">
<h2 style="${display}; font-weight: 800; font-size: 26px; letter-spacing: -0.02em; margin: 0 0 12px">Promo Seeds Scandinavia ApS</h2>
<p style="margin: 0 0 16px">Brede 75<br>DK-2800 Kongens Lyngby</p>
<p style="margin: 0"><a href="tel:+4570203333">+45 7020 3333</a><br>info@promoseeds.flowers</p>
</aside>
</div>
<script>
(function () {
  var form = document.getElementById('k-form');
  var status = document.getElementById('k-status');
  var button = form.querySelector('button');
  var query = new URLSearchParams(location.search);
  var MESSAGES = {
    sendt: 'Tak for din besked. Vi har modtaget den og svarer på mail.',
    ugyldig: 'Skriv en gyldig e-mailadresse.',
    mangler: 'Udfyld alle felter.',
    lang: 'Beskeden er for lang. Skriv højst 5.000 tegn.',
    vent: 'Du har prøvet for mange gange. Vent et minut, og prøv igen.',
    fejl: 'Beskeden blev ikke sendt. Prøv igen senere, ring på +45 7020 3333, eller skriv til info@promoseeds.flowers.'
  };
  function show(code) {
    if (!Object.prototype.hasOwnProperty.call(MESSAGES, code)) code = 'fejl';
    form.hidden = code === 'sendt';
    status.style.marginTop = form.hidden ? '0' : '20px';
    status.toggleAttribute('data-fejl', code !== 'sendt');
    status.textContent = MESSAGES[code];
  }
  // Siden, kunden kom fra, sendes med i mailen
  var from = '';
  try {
    var ref = new URL(document.referrer);
    from = ref.origin + ref.pathname;
    if (ref.origin === location.origin && ref.pathname === location.pathname) from = sessionStorage.getItem('kontakt-fra') || '';
    else sessionStorage.setItem('kontakt-fra', from);
  } catch (e) {}
  form.elements.fra.value = from || 'Direkte på kontaktsiden';
  form.elements.om.value = query.get('om') || 'kontakt';
  var vare = (query.get('vare') || '').slice(0, 80);
  if (vare) form.elements.besked.value = 'Vi vil gerne have et tilbud på: ' + vare + '\\n\\n';
  if (query.get('svar')) show(query.get('svar'));
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    button.disabled = true;
    button.textContent = 'Sender …';
    fetch(form.action, { method: 'POST', body: new FormData(form), headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (d) { show(d.code); })
      .catch(function () { show('fejl'); })
      .finally(function () { button.disabled = false; button.textContent = 'Send'; });
  });
})();
</script>
</main>`,
});

writePage({
  slug: "froegaver",
  title: "Frøgaver med jeres budskab – Promo Seeds",
  description: "Frøgaver til kunder og medarbejdere: terrakottapotter, Grow Bar, frøbomber, insekthotel og meget mere med jeres eget design.",
  css: `.gaver{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:20px}
.gave{background:#FFFFFF;border-radius:28px;padding:26px;box-sizing:border-box;display:flex;flex-direction:column;min-width:0;scroll-margin-top:20px}
.billede{height:230px;display:flex;align-items:center;justify-content:center;gap:16px;margin-bottom:22px}
.billede img{min-width:0;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}
.billede img+img{max-width:46%}.billede:has(img+img) img{max-width:46%}
.gave h2{${display};font-weight:800;font-size:26px;letter-spacing:-0.02em;line-height:1.15;margin:0 0 8px}
.gave p{margin:0;color:#3A4D40}
.gave .bund{margin-top:auto;padding-top:20px;display:flex;flex-wrap:wrap;gap:6px 18px;justify-content:space-between;align-items:baseline}
.gave .bund a{font-weight:600}.billede span{color:#2F5A3E;font-size:15px;font-weight:500}.gave strong{color:#14251B}`,
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / Frøgaver</nav>
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 20px 0 16px">Frøgaver</h1>
<p style="font-size: 20px; max-width: 640px; margin: 0 0 36px; color: #3A4D40">Gaver, der vokser hos modtageren. Priserne er uden moms.</p>
<ul class="gaver">
${gifts.map((g) => {
    const price = pr.froegaver.find((p) => p.navn === g.navn);
    const rows = price?.raekker;
    return giftCard(g, rows && `<p><strong>${money(rows[0][1], price.euro[0][0])}</strong> ved ${rows[0][0]} stk.<br><strong>${money(rows.at(-1)[1], price.euro.at(-1)[0])}</strong> ved ${rows.at(-1)[0]} stk.</p><p><a href="/priser/#froegaver">Se alle priser</a>`);
  }).join("\n")}<!--nye:vare:froegaver-->
</ul><!--nye:gavekategorier-->
${quote("Har I en anden idé?", "Vi laver også specialproduktion på vores egen frøfabrik.")}
</main>`,
});

const head = (name, intro) => `<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / ${esc(name)}</nav>
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 20px 0 16px">${esc(name)}</h1>
<p style="font-size: 20px; max-width: 680px; margin: 0 0 36px; color: #3A4D40">${esc(intro)}</p>`;
writePage({
  slug: "kundecases",
  title: "Kundecases – Promo Seeds",
  description: "Se frøposer, vi har lavet for blandt andre Viborg Kommune, Region Sjælland og Clever.",
  css: "",
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
${head("Kundecases", "Et udvalg af de opgaver, vi har løst for vores kunder.")}
<h2 style="${display}; font-weight: 800; font-size: clamp(30px, 4vw, 44px); letter-spacing: -0.03em; line-height: 1.05; margin: 0 0 24px">Frøposer, vi har lavet</h2>
${cases}
<p style="margin: 20px 0 0; font-weight: 600"><a href="/froeposer/">Læs om frøposer →</a></p>
${quote("Skal vi lave jeres frøpose?", "Skriv til os med størrelse, oplag og frøtype, så vender vi tilbage med et tilbud.")}
</main>`,
});

const steps = JSON.parse(read("scripts/froefabrik.json"));
writePage({
  slug: "froefabrik",
  title: "Vores frøfabrik – Promo Seeds",
  description: "Fra frøavl og rensning til design, pakning og lager. Se, hvordan jeres frøposer bliver til på vores egen frøfabrik.",
  css: `.trin{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:20px}
.trin li{background:#FFFFFF;border-radius:28px;padding:14px 14px 24px;min-width:0}
.trin img{display:block;width:100%;height:auto;border-radius:18px}
.trin h2{${display};font-weight:800;font-size:24px;letter-spacing:-0.02em;line-height:1.15;margin:18px 10px 6px}.trin p{margin:0 10px;color:#3A4D40;font-size:16px}`,
  main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
${head("Vores frøfabrik", "Jeres frøposer bliver udviklet og produceret på vores egen frøfabrik. Derfor kan vi arbejde fleksibelt og følge opgaven hele vejen fra frø til færdig pose.")}
<ul class="trin">
${steps.map((s, i) => `<li><img src="${esc(s.foto)}" alt="${esc(s.alt)}" width="960" height="720"${i > 3 ? ' loading="lazy"' : ""}><h2>${esc(s.navn)}</h2><p>${esc(s.tekst)}</p></li>`).join("\n")}
</ul>
${quote("Skal vi producere for jer?", "Fortæl os om jeres idé, så vender vi tilbage med et tilbud.")}
</main>`,
});

// Forsiden viser tilfældige frøgaver på kortene Gaveæsker og Plantekit.
// Terrakottapotten udelades, fordi den allerede har sit eget kort (Urtepotter).
// "forside": false holder gaver med meget små billeder væk fra forsiden.
const list = JSON.stringify(gifts.filter((g) => g.id !== "terrakottapotte" && g.forside !== false).map(({ id, navn, foto }) => ({ id, navn, foto }))).replace(/</g, "\\u003c");
const marker = /\/\*gaver\*\/.*?\/\*slut\*\//s;
if (!marker.test(home)) throw new Error("Fandt ikke /*gaver*/ i index.html");

// Forsiden viser tre sorter, der skal sås 6-8 uger efter i dag. public/js/saatid.js vælger dem efter datoen.
// saatider.json: { "B10080": { inde: ["03-1", "04-2"], ude: [...], skoen: true } }. -1 er første og -2 anden halvdel af måneden. Slut er med.
const MONTHS = "januar februar marts april maj juni juli august september oktober november december".split(" ");
function sowing() {
  const times = JSON.parse(read("scripts/saatider.json")), known = new Set();
  const line = (kind, label, [from, to]) => {
    const [a, b] = [from, to].map((v) => {
      const [, m, h] = v.match(/^(0[1-9]|1[0-2])-([12])$/) || [];
      if (!m) throw new Error(`saatider.json: ${v} er ikke en halv måned`);
      return { at: (m - 1) * 2 + (h - 1), name: MONTHS[m - 1] };
    });
    return `<p ${kind} data-fra="${a.at}" data-til="${b.at}">${label}<br><strong>${a.name === b.name ? a.name : `${a.name} – ${b.name}`}</strong></p>`;
  };
  const pairs = (v) => (!v ? [] : Array.isArray(v[0]) ? v : [v]);
  // Karse kan sås hele året og er derfor aldrig særligt aktuel. Passionsfrugt og rødgran giver først noget efter lang tid.
  const slow = ["B55541", "B55590"];
  const seasonal = (v) => pairs(v).filter(([a, b]) => !(a === "01-1" && b === "12-2"));
  const cards = types.flatMap((t) => t.grupper.flatMap((g) => g.sorter).filter((s) => s.foto && !slow.includes(s.varenr) && times[s.varenr]).map((s) => {
    const time = times[s.varenr];
    known.add(s.varenr);
    const lines = [...seasonal(time.ude).map((p) => line("data-ude", "Sås udendørs", p)), ...seasonal(time.inde).map((p) => line("data-inde", "Forspires indendørs", p))].join("");
    return lines && `<li data-nr="${esc(s.varenr)}" data-navn="${esc(s.navn)}" data-type="${t.slug}"${time.skoen ? " data-skoen" : ""}><a href="/${t.slug}/#${esc(s.varenr)}">${V(s.varenr, "foto", `<img src="${esc(s.foto)}" alt="" loading="lazy">`)}<h3>${V(s.varenr, "navn", esc(s.navn))}</h3>${V(s.varenr, "sort", s.sort ? `<p>${esc(s.sort)}</p>` : "")}<div>${lines}<span data-naeste>Næste såtid</span></div></a></li>`;
  })).filter(Boolean);
  const without = types.flatMap((t) => t.grupper.flatMap((g) => g.sorter)).filter((s) => !known.has(s.varenr)).map((s) => s.varenr);
  if (without.length) console.warn(`Vises ikke blandt de aktuelle frø på forsiden: ${without.join(", ")}`);
  return `
<section id="saatid" hidden style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 24px">
<style>#saatid ul{list-style:none;margin:28px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:20px}#saatid li a{display:block;height:100%;box-sizing:border-box;background:#FFFFFF;border-radius:24px;padding:14px 14px 22px;text-decoration:none;color:#14251B}#saatid img{display:block;width:100%;height:230px;object-fit:cover;border-radius:16px;background:#DCE6D6}#saatid h3{${display};font-weight:700;font-size:22px;line-height:1.2;margin:16px 8px 2px}#saatid li p{margin:0 8px;color:#4A5D50;font-size:15px}#saatid li div{margin-top:12px}#saatid li div p{color:#3A4D40}#saatid strong{color:#2F5A3E;font-size:18px}#saatid li span{display:inline-block;margin:10px 8px 0;background:#DCE6D6;color:#2F5A3E;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px}</style>
<h2 style="${display}; font-weight: 800; font-size: clamp(32px, 4vw, 52px); letter-spacing: -0.03em; line-height: 1.05; margin: 0 0 12px">Aktuelle frø at bestille nu</h2>
<p data-nu style="margin: 0; max-width: 640px; color: #4A5D50">Bestiller I i dag, er det tid til at så disse sorter om 6-8 uger.</p>
<p data-senere style="margin: 0; max-width: 640px; color: #4A5D50">Det er lavsæson for såning. Her er de næste sorter, der skal sås.</p>
<ul></ul>
<template id="saatid-sorter"><ul>
${cards.join("\n")}
</ul></template>
</section>
<script type="module" src="/js/saatid.js"></script>
`;
}
const season = /<!--saatid-->[\s\S]*?<!--\/saatid-->/;
if (!season.test(home)) throw new Error("Fandt ikke <!--saatid--> i index.html");
save("", home.replace(marker, () => `/*gaver*/${list}/*slut*/`).replace(season, () => `<!--saatid-->${fs.existsSync(new URL("scripts/saatider.json", root)) ? sowing() : ""}<!--/saatid-->`));

// Forhandlerlogin. Siden bag login ligger i src/sider.js og ikke i public/, så den kun kan ses efter login.
const formCss = `.boks{max-width:460px;background:#FFFFFF;border-radius:28px;padding:clamp(22px,4vw,36px);box-sizing:border-box}
.boks form{display:flex;flex-direction:column;gap:18px}
.boks label{display:flex;flex-direction:column;gap:6px;font-weight:600;font-size:16px}
.boks input{box-sizing:border-box;width:100%;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:13px 16px;font:inherit;font-weight:400}
.knap{align-self:flex-start;border:none;border-radius:999px;background:#D9622B;color:#FFFFFF;font:inherit;font-weight:600;padding:14px 28px;cursor:pointer}
.boks input:focus-visible,.knap:focus-visible{outline:3px solid #D9622B;outline-offset:2px}
.boks details{margin-top:26px;border-top:1px solid #DCE6D6;padding-top:20px}.boks summary{cursor:pointer;font-weight:600}.boks details form{margin-top:16px}
#svar{max-width:460px;box-sizing:border-box;margin:0 0 20px;padding:16px 20px;border-radius:14px;background:#DCE6D6;font-weight:500}#svar:empty{display:none}#svar[data-fejl]{background:#F2D9C7}`;
const answers = (ok, bad) => `(function () {
  var ok = ${JSON.stringify(ok)}, fejl = ${JSON.stringify(bad)};
  var kode = new URLSearchParams(location.search).get('svar');
  var felt = document.getElementById('svar');
  if (Object.prototype.hasOwnProperty.call(ok, kode)) felt.textContent = ok[kode];
  else if (Object.prototype.hasOwnProperty.call(fejl, kode)) { felt.textContent = fejl[kode]; felt.setAttribute('data-fejl', ''); }
})();`;
const wrap = (html) => `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
${html}
</main>`;
writePage({
  slug: "forhandler/login",
  title: "Forhandler login – Promo Seeds",
  description: "Log ind som forhandler hos Promo Seeds.",
  css: formCss,
  main: wrap(`${head("Forhandler login", "Log ind med jeres e-mail og adgangskode.")}
<p id="svar" role="status"></p>
<div class="boks">
<form action="/api/login" method="post">
<label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
<label>Adgangskode<input name="password" type="password" required maxlength="200" autocomplete="current-password"></label>
<button class="knap" type="submit">Log ind</button>
</form>
<details><summary>Glemt adgangskode, eller første gang?</summary>
<form action="/api/adgangskode/link" method="post">
<label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
<button class="knap" type="submit">Send mig et link</button>
</form>
</details>
</div>
<p style="margin: 24px 0 0">Er I ikke forhandler endnu? <a href="/forhandler/opret/" style="font-weight: 600">Opret jer her</a>.</p>
<script>${answers({
    sendt: "Hvis adressen er oprettet, har vi sendt et link til at vælge adgangskode. Tjek også spam.",
    gemt: "Adgangskoden er gemt. Log ind med den nye adgangskode.",
    ud: "Du er logget ud.",
    oprettet: "Tak, vi har modtaget jeres oplysninger. I kan logge ind nu og ser forhandlersiderne, så snart vi har godkendt jer.",
  }, {
    forkert: "E-mail eller adgangskode er forkert. Efter 10 forkerte forsøg lukkes der for login i 15 minutter.",
    vent: "Du har prøvet for mange gange. Vent et minut, og prøv igen.",
    inaktiv: "Du er logget ud, fordi der ikke har været aktivitet i 15 minutter.",
    udloebet: "Linket er brugt eller udløbet. Bed om et nyt.",
    fejl: "Noget gik galt. Prøv igen senere.",
  })}</script>`),
});
writePage({
  slug: "forhandler/adgangskode",
  title: "Vælg adgangskode – Promo Seeds",
  description: "Vælg adgangskode til forhandlerlogin.",
  css: formCss,
  main: wrap(`${head("Vælg adgangskode", "Brug mindst 8 tegn med både bogstaver og tal og mindst ét stort bogstav. Brug ikke en adgangskode, I har andre steder.")}
<p id="svar" role="status"></p>
<div class="boks">
<form action="/api/adgangskode" method="post">
<label>Ny adgangskode<input name="password" type="password" required minlength="8" maxlength="200" pattern="(?=.*\\d)(?=.*\\p{Lu}).*" title="Mindst 8 tegn med både bogstaver og tal og mindst ét stort bogstav" autocomplete="new-password"></label>
<label>Gentag adgangskoden<input name="gentag" type="password" required minlength="8" maxlength="200" pattern="(?=.*\\d)(?=.*\\p{Lu}).*" title="Mindst 8 tegn med både bogstaver og tal og mindst ét stort bogstav" autocomplete="new-password"></label>
<input type="hidden" name="token">
<button class="knap" type="submit">Gem adgangskode</button>
</form>
</div>
<script>document.querySelector('[name=token]').value = decodeURIComponent(location.hash.slice(1));
${answers({}, { kort: "Adgangskoden skal være på mindst 8 tegn og have både bogstaver og tal og mindst ét stort bogstav.", admin: "Administratorens adgangskode skal være på mindst 12 tegn.", forskellig: "De to adgangskoder er ikke ens." })}</script>`),
});
writePage({
  slug: "forhandler/opret",
  title: "Bliv forhandler – Promo Seeds",
  description: "Opret jer som forhandler hos Promo Seeds.",
  css: formCss,
  main: wrap(`${head("Bliv forhandler", "Udfyld felterne. Vi ser på jeres oplysninger og giver jer adgang til forhandlerpriser, grafiktest og fotoarkiv.")}
<p id="svar" role="status"></p>
<div class="boks">
<form action="/api/forhandler/opret" method="post">
<label>Virksomhed<input name="firma" required maxlength="160" autocomplete="organization"></label>
<label>Navn<input name="navn" required maxlength="120" autocomplete="name"></label>
<label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
<label>Telefon (valgfrit)<input name="telefon" type="tel" maxlength="40" autocomplete="tel"></label>
<label>Vælg adgangskode (mindst 8 tegn med bogstaver, tal og et stort bogstav)<input name="password" type="password" required minlength="8" maxlength="200" pattern="(?=.*\\d)(?=.*\\p{Lu}).*" title="Mindst 8 tegn med både bogstaver og tal og mindst ét stort bogstav" autocomplete="new-password"></label>
<div style="position: absolute; left: -9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off" aria-label="Lad feltet være tomt"></div>
<p style="margin: 0; font-size: 15px; color: #3A4D40">Når I opretter jer, bliver e-mailen også tilmeldt Promo Seeds' nyhedsbrev. I får en mail, hvor I bekræfter tilmeldingen, og I kan altid afmelde jer igen.</p>
<button class="knap" type="submit">Opret os som forhandler</button>
</form>
</div>
<p style="margin: 24px 0 0">Har I allerede en bruger? <a href="/forhandler/login/" style="font-weight: 600">Log ind</a>.</p>
<script>${answers({}, {
    mangler: "Udfyld virksomhed, navn og e-mail.",
    ugyldig: "E-mailadressen ser ikke rigtig ud. Prøv igen.",
    kort: "Adgangskoden skal være på mindst 8 tegn og have både bogstaver og tal og mindst ét stort bogstav.",
    vent: "Du har prøvet for mange gange. Vent et minut, og prøv igen.",
    fejl: "Noget gik galt. Prøv igen senere.",
  })}</script>`),
});
const shell = pageHtml({
  title: "%%TITEL%%",
  description: "Side for forhandlere.",
  css: `${formCss}
.faner{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 36px;align-items:center}
.faner a{padding:10px 18px;border-radius:999px;border:1.5px solid #14251B;text-decoration:none;font-weight:600}.faner a[aria-current]{background:#14251B;color:#FFFFFF}
.faner form{margin-left:auto}.faner button,.let{border:none;background:none;font:inherit;font-weight:600;text-decoration:underline;cursor:pointer;color:#14251B;padding:10px 4px}
.kort{background:#FFFFFF;border-radius:28px;padding:clamp(18px,3vw,30px);box-sizing:border-box;min-width:0}
.gitter{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:20px;align-items:start}
main h2{${display};font-weight:800;font-size:clamp(26px,3.4vw,38px);letter-spacing:-0.02em;line-height:1.1;margin:48px 0 10px}
main h3{${display};font-weight:700;font-size:21px;line-height:1.2;margin:0 0 10px}
.tal{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:16px}.tal th,.tal td{text-align:right;padding:7px 6px;border-top:1px solid #DCE6D6}.tal th{border-top:none;font-size:14px;color:#4A5D50;font-weight:600}.tal th:first-child,.tal td:first-child{text-align:left}
.svar{padding:16px 20px;border-radius:14px;background:#DCE6D6;font-weight:500;margin:0 0 24px}.svar.fejl{background:#F2D9C7}
.knap{display:inline-block;text-decoration:none}a.knap:hover{color:#FFFFFF}.knap:disabled{opacity:.5;cursor:default}`,
  main: wrap("%%INDHOLD%%"),
});
fs.writeFileSync(new URL("src/sider.js", root), `// Bygget af scripts/build-sider.mjs. Ret rammen der. Indholdet ligger i src/forhandler.js.
export const ramme = ${JSON.stringify(shell)};
// Siden for en frøkategori, der er oprettet i fotoarkivet. %%1%% er navnet, %%2%% teksten og %%3%% billedet.
export const kategoriside = ${JSON.stringify(pageHtml(typePage({ slug: "%%4%%", titel: "%%1%%", intro_html: "<span>%%2%%</span> <span>Vægt og antal frø er pr. pose.</span>", foto: "%%3%%", grupper: [{ sorter: [] }] }, "%%2%%")))};
`);

const strings = (file, re) => [...read(file).matchAll(re)].map((m) => JSON.parse(m[1]));
const inT = /\bT\(("(?:[^"\\]|\\.)+")/g;
const scripts = {
  grafiktest: [...new Set([...strings("public/js/grafiktest.js", inT), ...strings("public/js/grafikark.js", inT), ...strings("public/js/forlaeng.js", inT), ...strings("src/forlaeng.js", /\banswer\(\d+, ("[^"]+")/g)])],
  // Serverens fejl ved upload vises også af filer.js
  filer: [...new Set([...strings("public/js/filer.js", inT), ...strings("src/forhandler.js", /\b(?:answer\(\d+, |error: )("[^"]+")/g)])],
};
// Workeren bruger den samme ordbog til siderne bag login og til mails
fs.writeFileSync(new URL("src/ordbog.js", root), `// Bygget af scripts/build-sider.mjs ud fra scripts/oversaettelser.json.
export const ordbog = ${JSON.stringify(ordbog)};
export const SCRIPTS = ${JSON.stringify(scripts)};
`);
for (const l of Object.values(found)) l.sort((a, b) => IN_SEARCH.indexOf(a.u.slice(1, -1)) - IN_SEARCH.indexOf(b.u.slice(1, -1)));
fs.writeFileSync(new URL("src/soegning.js", root), `// Bygget af scripts/build-sider.mjs. Siderne i søgningen. Produkterne lægges til i src/produkter.js.
export const sider = ${JSON.stringify(found)};
`);
// Bredde og højde på et foto i WebP
function pixels(foto) {
  if (!foto) return {};
  const d = fs.readFileSync(new URL(`public${foto}`, root)), kind = d.toString("latin1", 12, 16);
  if (kind === "VP8 ") return { b: d.readUInt16LE(26) & 0x3fff, h: d.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8L") { const n = d.readUInt32LE(21); return { b: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  if (kind === "VP8X") return { b: d.readUIntLE(24, 3) + 1, h: d.readUIntLE(27, 3) + 1 };
  throw new Error(`${foto} er ikke WebP`);
}
// Produkterne i fotoarkivet
fs.writeFileSync(new URL("src/varer.js", root), `// Bygget af scripts/build-sider.mjs ud fra froegaver.json, froetyper.json og froeposer.json.
// Adresser, som en ny kategori ikke kan få: siderne i public/ og de gamle adresser i _redirects
export const optaget = ${JSON.stringify([...new Set([...fs.readdirSync(new URL("public", root)), ...[...read("public/_redirects").matchAll(/^\/([^/\s]+)/gm)].map((m) => m[1]), "api", "andre", "mangler", "design"])].filter((s) => /^[a-z0-9-]+$/.test(s)).sort())};
export const varer = ${JSON.stringify([
    ...gifts.map((g) => ({ id: g.id, kat: "froegaver", navn: g.navn, tekst: g.tekst, foto: g.foto, ...pixels(g.foto) })),
    ...types.flatMap((t) => t.grupper.flatMap((g) => g.sorter).map((s) => ({ id: s.varenr, kat: t.slug, navn: s.navn, sort: s.sort || "", maal: amount(s), tekst: "", foto: s.foto || "", ...pixels(s.foto) }))),
    ...fp.eksempler.map((e) => ({ id: caseId(e), kat: "kundecases", navn: e.kunde, foto: e.foto, ...pixels(e.foto) })),
  ])};
`);
const { previews } = await import("../src/forhandler.js");
for (const [lang, r] of Object.entries(report)) {
  for (const html of previews()) translateHtml(html, lang, ordbog[lang], r);
  for (const key of Object.values(scripts).flat()) (Object.hasOwn(ordbog[lang], key) ? r.used : r.missing).add(key);
}
let gaps = 0;
for (const [lang, { missing }] of Object.entries(report)) {
  gaps += missing.size;
  if (missing.size) console.warn(`\nMangler på ${LANGS[lang][0].toLowerCase()} (vises på dansk):\n${[...missing].map((s) => `  ${s}`).join("\n")}`);
}
const unused = Object.keys(table).filter((k) => !Object.hasOwn(priceTexts, k) && !MONTHS.includes(k) && !Object.values(report).some((r) => r.used.has(k)));
if (unused.length) console.warn(`\nBruges ikke længere og kan slettes i oversaettelser.json:\n${unused.map((s) => `  ${s}`).join("\n")}`);
console.log(gaps ? `\n${gaps} oversættelser mangler.` : "\nAlle tekster er oversat.");
