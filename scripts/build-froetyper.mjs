// Bygger public/<slug>/index.html for hver frøtype ud fra froetyper.json.
// Top og bund hentes fra public/index.html, så de kun skal rettes ét sted.
// Kør: npm run build:froetyper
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
<h2>${esc(s.navn)}</h2>
<p>${esc(s.sort)}</p>${s.varenr ? `\n<p class="nr">Varenr. ${esc(s.varenr)}</p>` : ""}
</li>`;

for (const t of types) {
  const html = `<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.titel)} – frøtyper hos Promo Seeds</title>
<meta name="description" content="${esc(t.intro)} ${t.sorter.length} sorter til frøposer, frøgaver og vækstgaver.">
${fonts}
<style>
body{margin:0;background:#EEF2EA}
a{color:#14251B}a:hover{color:#2F5A3E}
.tabs a{padding:11px 20px;border-radius:999px;border:1.5px solid #14251B;text-decoration:none;font-weight:600}
.tabs a[aria-current]{background:#14251B;color:#FFFFFF}
.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr));gap:20px}
.card{background:#FFFFFF;border-radius:24px;padding:14px 14px 20px}
.card h2{${display};font-weight:700;font-size:21px;line-height:1.2;margin:16px 8px 4px}
.card p{margin:0 8px;color:#4A5D50;font-size:15px}
.card .nr{margin-top:8px;font-size:14px}
.foto{position:relative;aspect-ratio:1;border-radius:16px;overflow:hidden;background:#DCE6D6;display:flex;align-items:center;justify-content:center}
.foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
@media(max-width:540px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{padding:10px 10px 16px;border-radius:20px}.card h2{font-size:18px;margin:12px 4px 4px;overflow-wrap:break-word;hyphens:auto}.card p{margin-left:4px;margin-right:4px}}
</style>
</head>
<body>
<div style="font-family: 'Instrument Sans', system-ui, sans-serif; color: #14251B; background: #EEF2EA; font-size: 17px; line-height: 1.55">

${top}

<main style="max-width: 1240px; margin: 0 auto; padding: 48px 24px 72px">
<nav aria-label="Brødkrumme" style="font-size: 15px; color: #4A5D50"><a href="/">Forside</a> / <a href="/#froetyper">Frøtyper</a> / ${esc(t.titel)}</nav>
<div style="display: flex; flex-wrap: wrap; gap: 32px 48px; align-items: center; margin: 20px 0 40px">
<div style="flex: 1 1 420px; min-width: 0">
<h1 style="${display}; font-weight: 800; font-size: clamp(40px, 6vw, 68px); line-height: 1.0; letter-spacing: -0.035em; margin: 0 0 16px">${esc(t.titel)}</h1>
<p style="font-size: 20px; max-width: 600px; margin: 0 0 28px; color: #3A4D40">${esc(t.intro)}</p>
<nav class="tabs" aria-label="Frøtyper" style="display: flex; flex-wrap: wrap; gap: 10px">
${types.map((o) => `<a href="/${o.slug}/"${o === t ? ' aria-current="page"' : ""}>${esc(o.titel)}</a>`).join("\n")}
</nav>
</div>
<img src="/img/froe/${t.slug}.webp" alt="" style="flex: 1 1 420px; min-width: 0; max-width: 100%; height: clamp(200px, 26vw, 320px); object-fit: cover; border-radius: 28px">
</div>
<ul class="grid">
${t.sorter.map(card).join("\n")}
</ul>
<section style="background: #2F5A3E; color: #EEF2EA; border-radius: 32px; padding: 40px; margin-top: 56px; display: flex; flex-wrap: wrap; gap: 24px; align-items: center; justify-content: space-between">
<div style="flex: 1 1 320px; min-width: 0">
<h2 style="${display}; font-weight: 800; font-size: 34px; letter-spacing: -0.02em; line-height: 1.1; margin: 0 0 10px">Har I fundet jeres frø?</h2>
<p style="margin: 0; color: #DCE6D6">Skriv til os med sort og varenummer, så vender vi tilbage med et tilbud.</p>
</div>
<a href="mailto:info@promoseeds.flowers?subject=${encodeURIComponent(`Tilbud på frø: ${t.titel}`)}" style="background: #D9622B; color: #FFFFFF; text-decoration: none; font-weight: 600; padding: 16px 28px; border-radius: 999px">Få et tilbud</a>
</section>
</main>

${footer}

</div>
</body>
</html>
`;
  const dir = new URL(`public/${t.slug}/`, root);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(new URL("index.html", dir), html);
  console.log(`${t.slug}: ${t.sorter.length} sorter`);
}
