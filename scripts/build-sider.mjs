// Bygger undersiderne i public/: frøtyperne ud fra froetyper.json frøposer ud fra froeposer.json og priser ud fra priser.json.
// Top og bund hentes fra public/index.html, så de kun skal rettes ét sted.
// Kør: npm run build:sider
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
const home = read("public/index.html");
const types = JSON.parse(read("scripts/froetyper.json"));

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const between = (from, to) => {
  const a = home.indexOf(from);
  const b = home.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Fandt ikke ${from} … ${to} i index.html`);
  return home.slice(a, b + to.length);
};
const fonts = between('<link rel="preconnect"', 'rel="stylesheet">');
const top = between('<div style="background: #14251B; color: #DCE6D6; font-size: 14px">', "</header>");
const footer = between("<footer", "</footer>");
const display = "font-family: 'Bricolage Grotesque', sans-serif";

const card = (s, i) => `<li class="card">
<div class="foto"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#2F5A3E" stroke-width="1.5" aria-hidden="true"><path d="M12 21V11"></path><path d="M12 11c0-4 3-7 7-7 0 4-3 7-7 7z"></path><path d="M12 14c0-3-2.5-5.5-6-5.5 0 3 2.5 5.5 6 5.5z"></path></svg>${
  s.foto ? `<img src="${esc(s.foto)}" alt="" ${i < 4 ? "" : 'loading="lazy" '}onerror="this.remove()">` : ""}</div>
<h3>${esc(s.navn).replace(/(?<=[a-zæøå])blanding$/, "&shy;blanding")}</h3>
${s.sort ? `<p>${esc(s.sort)}</p>` : ""}
<p class="nr">${[s.gram && `${esc(s.gram)} g`, s.froe && `ca. ${s.froe} frø`].filter(Boolean).join(" · ")}<br>Varenr. ${esc(s.varenr)}</p>
${s.oeko || s.plantepas ? `<p class="maerker">${s.oeko ? `<span>${s.oeko === "kun" ? "Økologisk" : "Fås også økologisk"}</span>` : ""}${s.plantepas ? "<span>Kræver plantepas</span>" : ""}</p>` : ""}
</li>`;

function writePage({ slug, title, description, css, main }) {
  const html = `<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${fonts}
<style>
body{margin:0;background:#EEF2EA}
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
  const dir = new URL(`public/${slug}/`, root);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(new URL("index.html", dir), html);
  console.log(slug);
}

const quote = (heading, text, subject) => `<section style="background: #2F5A3E; color: #EEF2EA; border-radius: 32px; padding: 40px; margin-top: 56px; display: flex; flex-wrap: wrap; gap: 24px; align-items: center; justify-content: space-between">
<div style="flex: 1 1 320px; min-width: 0">
<h2 style="${display}; font-weight: 800; font-size: 34px; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 10px">${esc(heading)}</h2>
<p style="margin: 0; color: #DCE6D6">${esc(text)}</p>
</div>
<a href="mailto:info@promoseeds.flowers?subject=${encodeURIComponent(subject)}" style="background: #D9622B; color: #FFFFFF; text-decoration: none; font-weight: 600; padding: 16px 28px; border-radius: 999px">Få et tilbud</a>
</section>`;

const typeCss = `.tabs a{padding:11px 20px;border-radius:999px;border:1.5px solid #14251B;text-decoration:none;font-weight:600}
.tabs a[aria-current]{background:#14251B;color:#FFFFFF}
.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:20px}
.card{background:#FFFFFF;border-radius:24px;padding:14px 14px 20px}
.card h3{${display};font-weight:700;font-size:21px;line-height:1.2;margin:16px 8px 4px}
.card p{margin:0 8px;color:#4A5D50;font-size:15px}
.card .nr{margin-top:8px;font-size:14px}
.maerker{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px!important}.maerker span{background:#DCE6D6;color:#2F5A3E;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px}
.card h3,.card p{overflow-wrap:break-word;hyphens:auto}
.foto{position:relative;aspect-ratio:1;border-radius:16px;overflow:hidden;background:#DCE6D6;display:flex;align-items:center;justify-content:center}
.foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
@media(max-width:540px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{padding:10px 10px 16px;border-radius:20px}.card h3{font-size:18px;margin:12px 4px 4px;overflow-wrap:break-word;hyphens:auto}.card p{margin-left:4px;margin-right:4px}}`;

for (const t of types) {
  writePage({
    slug: t.slug,
    title: `${t.titel} – frøtyper hos Promo Seeds`,
    description: `${t.intro} ${t.grupper.reduce((n, g) => n + g.sorter.length, 0)} sorter til frøposer, frøgaver og vækstgaver.`,
    css: typeCss,
    main: `<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / <a href="/#froetyper">Frøtyper</a> / ${esc(t.titel)}</nav>
<div style="display: flex; flex-wrap: wrap; gap: 32px 48px; align-items: center; margin: 20px 0 40px">
<div style="flex: 1 1 420px; min-width: 0">
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 0 0 16px">${esc(t.titel)}</h1>
<p style="font-size: 20px; max-width: 600px; margin: 0 0 28px; color: #3A4D40">${esc(t.intro)} Vægt og antal frø er pr. pose.</p>
<nav class="tabs" aria-label="Frøtyper" style="display: flex; flex-wrap: wrap; gap: 10px">
${types.map((o) => `<a href="/${o.slug}/"${o === t ? ' aria-current="page"' : ""}>${esc(o.titel)}</a>`).join("\n")}
</nav>
</div>
<img src="/img/froe/${t.slug}.webp" alt="" style="flex: 1 1 420px; min-width: 0; max-width: 100%; height: clamp(200px, 26vw, 320px); object-fit: cover; border-radius: 28px">
</div>
${t.grupper.map((g) => `${g.titel ? `<h2 style="${display}; font-weight: 800; font-size: clamp(28px, 4vw, 40px); letter-spacing: -0.03em; line-height: 1.05; margin: 56px 0 8px">${esc(g.titel)}</h2>\n<p style="margin: 0 0 24px; color: #3A4D40">${esc(g.note)}</p>` : `<h2 style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)">Sorter</h2>`}
<ul class="grid">
${g.sorter.map(card).join("\n")}
</ul>`).join("\n")}
${quote("Har I fundet jeres frø?", "Skriv til os med sort og varenummer, så vender vi tilbage med et tilbud.", `Tilbud på frø: ${t.titel}`)}
</main>`,
  });
}

const fp = JSON.parse(read("scripts/froeposer.json"));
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
</section>
</div>
<section style="margin: 56px 0">
<h2 style="${display}; font-weight: 800; font-size: clamp(30px, 4vw, 44px); letter-spacing: -0.03em; line-height: 1.05; margin: 0 0 24px">Frøposer, vi har lavet</h2>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 20px">
${fp.eksempler.map((e) => `<figure style="margin: 0; background: #FFFFFF; border-radius: 28px; padding: 14px 14px 18px"><img src="${esc(e.foto)}" alt="Frøposer med tryk for ${esc(e.kunde)}" width="1000" height="750" loading="lazy" style="display: block; width: 100%; height: auto; border-radius: 18px"><figcaption style="margin: 14px 8px 0; font-weight: 600">${esc(e.kunde)}</figcaption></figure>`).join("\n")}
</div>
</section>
<section style="background: #FFFFFF; border-radius: 28px; overflow: hidden; margin-top: 20px; display: flex; flex-wrap: wrap; align-items: stretch">
<img src="/img/froeposer/urter-i-potter.webp" alt="" loading="lazy" style="flex: 1 1 480px; min-width: 0; max-width: 100%; height: 260px; object-fit: cover">
<div style="flex: 1 1 320px; min-width: 0; padding: 32px; box-sizing: border-box; align-self: center">
<h2 style="${display}; font-weight: 800; font-size: 30px; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 14px">Vælg frø til posen</h2>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 8px 20px; font-weight: 600">${types.map((o) => `<a href="/${o.slug}/">${esc(o.titel)}</a>`).join("")}</p>
</div>
</section>
<p style="margin: 24px 0 0; font-weight: 600"><a href="/priser/">Se priser på frøposer →</a></p>
${quote("Skal vi lave jeres frøpose?", "Skriv til os med størrelse, oplag og frøtype, så vender vi tilbage med et tilbud.", "Tilbud på frøposer")}
</main>`,
});

const pr = JSON.parse(read("scripts/priser.json"));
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
  description: "Kundepriser for 2027 på frøposer med eget tryk, urtepotter og andre vækstgaver. Alle priser er uden moms.",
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
<p style="font-size: 20px; max-width: 640px; margin: 0 0 28px; color: #3A4D40">Priser på frøposer med eget tryk, urtepotter og andre vækstgaver. Alle priser er pr. stk. i danske kroner og uden moms.</p>
<section class="kort" style="background: #14251B; color: #FFFFFF">
<h2>Priseksempel</h2>
<p style="color: #B9C8B4">${esc(pr.fremhaevetTekst)}</p>
<div class="fx">${pr.fremhaevet.map(([a, k]) => `<div><strong>${k} kr.</strong>pr. stk. ved ${a} stk.</div>`).join("")}</div>
</section>

<h2 class="afsnit">Frøposer</h2>
<p style="margin: 0; color: #3A4D40">Med 4-farvet tryk på begge sider. Specialiteter og blomsterblandinger har et tillæg på 12 øre pr. frøpose.</p>
<div class="gitter">
${pr.froeposer.map((m) => `<section class="kort"><h3>${esc(m.navn)}</h3><p>${esc(m.note)}</p>
${priceTable(`Frøposer i ${m.navn}, kr. pr. stk. uden moms`, ["Antal", ...pr.stoerrelser.map(([s, f]) => `${esc(s)}<small>Tryk ${esc(f)}</small>`)], m.raekker, true)}</section>`).join("\n")}
</div>
<p style="margin: 24px 0 0; display: flex; flex-wrap: wrap; gap: 8px 22px; font-weight: 600"><span style="font-weight: 400">Se frølisterne:</span>${types.map((o) => `<a href="/${o.slug}/">${esc(o.titel)}</a>`).join("")}</p>

<h2 class="afsnit">Vækstgaver</h2>
<p style="margin: 0; color: #3A4D40">Vælg fx purløg, persille, basilikum, jordbær, sommerblomster, solsikke, tallerkensmækker, forglemmigej eller juletræ. Andre sorter fås på forespørgsel.</p>
<div class="gitter" style="grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr))">
${pr.vaekstgaver.map((g) => `<section class="kort" style="padding: 26px 24px"><h3 style="font-size: 23px">${esc(g.navn)}</h3><p style="font-size: 15px">${esc(g.tekst)}</p>
${priceTable(`${g.navn}, kr. pr. stk. uden moms`, ["Antal", "Kr. pr. stk."], g.raekker)}
<p style="font-size: 14px; margin-top: 14px">${esc(g.pakning)}</p></section>`).join("\n")}
</div>

<h2 class="afsnit">Vilkår for frøposer</h2>
<div class="gitter">
<section class="kort"><h3>Over- og underlevering</h3><p>Ved hver produktion kan antallet afvige fra det bestilte.</p>
${priceTable("Mulig afvigelse i antal", ["Antal frøposer", "Afvigelse"], pr.tolerance.map(([a, b]) => [a, `± ${b} %`]))}</section>
<section class="kort"><h3>Flere designs</h3><p>Ved ordrer på op til 25.000 frøposer bruger I prisen for det samlede antal og lægger 120 euro til én gang for hvert ekstra design. Flere designs over 25.000 stk. fås på forespørgsel.</p>
<h3 style="margin-top: 28px">Særlig pakning</h3>
${priceTable("Tillæg for særlig pakning", ["Pakning", "Tillæg pr. frøpose"], [["Løst i karton, under 200 stk.", "0,023 euro"], ["Løst i karton, under 500 stk.", "0,017 euro"], ["I bakke", "på forespørgsel"]])}</section>
</div>
<p style="margin: 20px 4px 0; color: #4A5D50; font-size: 15px">Alle priser er uden moms. Der er forbehold for fejl og udeladelser i priser og produktspecifikationer.</p>

<section class="kort" style="margin-top: 56px; background: #DCE6D6">
<h2>Vil I være forhandler?</h2>
<p style="color: #14251B">Ønsker I at blive forhandler af vores produkter, så kontakt os på <a href="mailto:info@promoseeds.flowers?subject=Forhandler" style="font-weight: 600">info@promoseeds.flowers</a>.</p>
</section>
${quote("Skal vi regne på jeres opgave?", "Skriv til os med størrelse, oplag og frøtype, så vender vi tilbage med et tilbud.", "Tilbud")}
</main>`,
});
