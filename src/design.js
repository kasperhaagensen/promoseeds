// Design din frøpose. Kun admin kan oprette et design og ser menupunktet. Et gemt design kan også åbnes med e-mail og lot nr. på /design/.
// Selve designet laves i browseren (public/js/design.js). Her gemmes det: teksten i site_designs og billederne i R2 under design/<lot nr.>/.
// Værktøjet er kun på dansk, så længe det er en prøve.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { currentUser, go, toLogin, withDb } from "./auth.js";
import { HEADERS, notFound, page } from "./forhandler.js";
import { esc } from "./kort.js";
import { siteOf } from "./oversaet.js";
import { seedList } from "./produkter.js";

const LIST = "/forhandler/design/";
// Uden 0, O, 1 og I, som er svære at kende fra hinanden
const SIGNS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOT = /^MG-[2-9A-HJ-NP-Z]{5}$/;
const ASSET = /^[0-9a-f]{24}(\.ark)?\.(png|jpg|webp)$/;
const TYPE = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const COOKIE = "__Host-design", HOURS = 12;
const MAX_DATA = 200000, MAX_FILE = 20 * 1024 * 1024, MAX_FILES = 120;
// Højst så mange poser, når baggrundsfarven skal vælges her
export const COLOUR_UP_TO = 10000;
export const SIZES = ["62,09 x 79 mm", "87,09 x 127 mm", "101,6 x 152,5 mm"];
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const tokenOf = (request) => (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
const json = (status, body) => Response.json(body, { status, headers: HEADERS });

let ready = false;
const db = (env, run) => withDb(env, async (sql) => {
  if (!ready) {
    await sql`create table if not exists site_designs (
      id text primary key,
      email text,
      data text not null,
      version int not null default 1,
      failed_logins int not null default 0,
      locked_until timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`;
    await sql`create table if not exists site_design_sessions (
      token_hash text primary key,
      design_id text not null references site_designs(id) on delete cascade,
      expires_at timestamptz not null
    )`;
    ready = true;
  }
  return run(sql);
});

// Hvem må åbne designet? admin: dig. guest: den, der er logget ind med e-mail og lot nr. til netop det design.
async function access(request, env, id) {
  const user = await currentUser(request, env);
  if (user?.role === "admin") return { admin: true, user };
  const token = tokenOf(request);
  if (!token || !LOT.test(id)) return null;
  const [hit] = await db(env, (sql) => sql`select 1 as ok from site_design_sessions where token_hash = ${sha256(token)} and design_id = ${id} and expires_at > now()`);
  return hit ? { admin: false } : null;
}

// ---- Siderne ----
const css = `<style>
.valg3{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:12px;margin:0 0 22px}
.valg3 label,.felter .valg3 label{margin:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:10px;padding:18px 10px;border:1.5px solid #7C8F80;border-radius:20px;cursor:pointer;font-weight:600;text-align:center}.valg3 label:has(:checked){border-color:#D9622B;box-shadow:inset 0 0 0 2px #D9622B}.valg3 label:has(:focus-visible){outline:3px solid #1565C0;outline-offset:2px}
.valg3 input{position:absolute;opacity:0}.valg3 i{display:block;background:#DCE6D6;border:1.5px solid #2F5A3E;border-radius:3px;box-sizing:border-box}
.felter label,.felter .navn{display:block;font-weight:600;font-size:16px;margin:0 0 16px}.felter .navn{margin-bottom:8px}
.felter select,.felter input[type=number],.felter input[type=email],.felter input[type=text],.felter textarea{display:block;box-sizing:border-box;width:100%;margin-top:6px;border:1.5px solid #7C8F80;border-radius:14px;background:#FFFFFF;color:#14251B;padding:11px 14px;font:inherit;font-weight:400}
.felter label.kryds{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin-bottom:10px}.kryds input{width:20px;height:20px;flex:none;margin:2px 0 0}
.note{font-size:15px;color:#3A4D40;margin:0 0 14px}[hidden]{display:none!important}
.farver{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:3px;max-width:420px}.farver button{aspect-ratio:1;border:1px solid rgba(20,37,27,.25);border-radius:5px;padding:0;cursor:pointer;min-width:0}.farver button[aria-pressed=true]{outline:3px solid #14251B;outline-offset:1px;position:relative;z-index:1}.farver button:focus-visible{outline:3px solid #1565C0;outline-offset:1px;position:relative;z-index:1}
.cmyk{display:grid;grid-template-columns:44px repeat(4,minmax(0,1fr));gap:8px;align-items:end;max-width:420px;margin:12px 0 18px}.felter .cmyk label{margin:0;font-size:14px}.felter .cmyk input{padding:8px 6px;border-radius:10px;margin-top:2px}.cmyk i{display:block;height:42px;border-radius:10px;border:1px solid #7C8F80}
.lille{border:1.5px solid #14251B;background:#FFFFFF;color:#14251B;border-radius:999px;font:inherit;font-weight:600;font-size:15px;padding:8px 14px;cursor:pointer;display:inline-block}.lille[aria-pressed=true],.lille[aria-selected=true]{background:#14251B;color:#FFFFFF}.lille:disabled{opacity:.45;cursor:default}.lille:focus-visible,.felter :focus-visible{outline:3px solid #1565C0;outline-offset:2px}
.raekke{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
.bord{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:24px;align-items:start}@media(max-width:860px){.bord{grid-template-columns:minmax(0,1fr)}}@media(min-width:861px){.flade{position:sticky;top:16px}}
.flade canvas{display:block;margin:0 auto;max-width:100%}#tegning{touch-action:none;outline-offset:3px}#tegning:focus-visible{outline:3px solid #1565C0}
.felter h3{margin-top:0}.felter details{border-top:1px solid #DCE6D6;padding:14px 0}.felter summary{cursor:pointer;font-weight:700}.felter details>:nth-child(2){margin-top:14px}
.fotos:not(:has(button)){display:block!important;font-size:15px;color:#3A4D40}.fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px;margin:0 0 14px}.fotos button{padding:0;border:1.5px solid #7C8F80;border-radius:12px;background:#FFFFFF;overflow:hidden;cursor:pointer}.fotos img{display:block;width:100%;height:76px;object-fit:cover}
.status{font-weight:600;margin:0}.adv{margin:12px 0 0;padding-left:20px}
.drej{display:grid;grid-template-columns:minmax(0,1fr) 92px;gap:12px;align-items:center}.drej input{margin-top:0!important}
</style>`;
const sizeBoxes = `<div class="valg3" role="radiogroup" aria-label="Størrelse">${[[62, 79], [87, 127], [102, 153]].map(([w, h], i) => `<label><input type="radio" name="size" value="${i}"${i ? "" : " checked"}><i style="width: ${w * 0.55}px; height: ${h * 0.55}px"></i>${SIZES[i]}</label>`).join("")}</div>`;
const seedOptions = (seeds) => {
  const groups = [...new Set(seeds.map((s) => s.kat))];
  return groups.map((g) => `<optgroup label="${esc(g)}">${seeds.filter((s) => s.kat === g).map((s) => `<option value="${esc(s.id)}">${esc([s.navn, s.sort].filter(Boolean).join(", "))}${s.nr ? ` (${esc(s.nr)})` : ""}</option>`).join("")}</optgroup>`).join("");
};
const TRY = `<span>Kun du som administrator kan se værktøjet og menupunktet.</span>`;
const NOTES = { slettet: "Designet er slettet.", fejl: "Udfyld størrelse, frø og antal." };

async function listPage(user, env, url) {
  const [seeds, rows] = await Promise.all([seedList(env), db(env, (sql) => sql`select id, email, data, to_char(updated_at at time zone 'Europe/Copenhagen', 'DD.MM.YYYY HH24:MI') as changed from site_designs where now() is not null order by updated_at desc limit 200`)]);
  const code = url.searchParams.get("svar"), names = new Map(seeds.list.map((s) => [s.id, s.navn]));
  const item = (r) => {
    const d = JSON.parse(r.data);
    return `<div class="kort"><h3><a href="/design/${r.id}/">${r.id}</a></h3><p style="margin: 0 0 10px; color: #3A4D40; overflow-wrap: anywhere">${esc(names.get(d.seed) || d.seed)}, ${SIZES[d.size]}<br>${Number(d.qty).toLocaleString("da-DK")} stk.<br>${r.email ? esc(r.email) : "Ikke sendt til nogen endnu"}<br>Rettet ${r.changed}</p><details><summary style="cursor: pointer; font-weight: 600">Slet</summary><form action="/api/design/slet" method="post"><input type="hidden" name="id" value="${r.id}"><button class="let" type="submit">Ja, slet designet</button></form></details></div>`;
  };
  return page(user, LIST, "Design din frøpose", `Vælg pose, frø og antal. Så får designet sit eget lot nr., og du kan lave forside og bagside. ${TRY}`, `${css}${Object.hasOwn(NOTES, code || "") ? `<p class="svar" role="status">${NOTES[code]}</p>` : ""}
<form class="kort felter" id="ny" action="/api/design/opret" method="post" style="max-width: 760px"><h3>Nyt projekt</h3>
<span class="navn">1. Posens størrelse</span>${sizeBoxes}
<label>2. Frø<select name="seed" required><option value="">Vælg frø</option>${seedOptions(seeds.list)}</select></label>
<label>3. Antal<input type="number" name="qty" min="500" max="5000000" step="1" value="5000" required inputmode="numeric"></label>
<div id="farvevalg"><span class="navn">4. Baggrundsfarve</span><p class="note">Ved 10.000 stk. eller færre vælger du baggrundsfarven her. Du kan ændre den senere.</p><div id="farve"></div><label class="kryds"><input type="checkbox" name="edge" value="1"><span>Farv helt ud til kanten, også de 4 mm i hver side.</span></label></div>
<p class="note" id="ingenfarve" hidden>Ved mere end 10.000 stk. er baggrunden hvid. I kan stadig lægge jeres egen grafik ind, men de yderste 4 mm i hver side er altid hvide.</p>
<input type="hidden" name="bg" value="0 0 0 0"><button class="knap" type="submit">Opret projekt</button></form>
<h2>Dine projekter</h2>${rows.length ? `<div class="gitter" style="margin-top: 20px">${rows.map(item).join("")}</div>` : "<p>Ingen endnu.</p>"}
<script type="module" src="/js/design-ny.js"></script>`, { single: true });
}

const LOGIN_NOTES = { forkert: "E-mail eller lot nr. er forkert.", vent: "Du har prøvet for mange gange. Vent lidt, og prøv igen.", ud: "Du er logget ud." };
const loginPage = (code, lot) => page({}, "/design/", "Åbn dit design", "Log ind med den e-mail, designet er gemt med, og posens lot nr.", `${css}${Object.hasOwn(LOGIN_NOTES, code || "") ? `<p class="svar${code === "ud" ? "" : " fejl"}" role="status">${LOGIN_NOTES[code]}</p>` : ""}
<form class="kort felter" action="/api/design/login" method="post" style="max-width: 460px"><label>E-mail<input type="email" name="email" required maxlength="254" autocomplete="username"></label><label>Lot nr.<input type="text" name="lot" required maxlength="12" placeholder="MG-" value="${esc(lot)}" autocapitalize="characters" autocomplete="off" spellcheck="false"></label><button class="knap" type="submit">Åbn designet</button></form>`, { single: true, nav: "" });

const tool = (who, d, seeds) => {
  const boot = { id: d.id, version: d.version, email: d.email || "", admin: who.admin, data: JSON.parse(d.data), seeds: seeds.list, hires: seeds.hires };
  return page(who.user || {}, `/design/${d.id}/`, d.id, `Det er posens lot nr. ${who.admin ? TRY : ""}`, `${css}
<div class="raekke" role="tablist" aria-label="Side"><button class="lille" type="button" role="tab" id="fane-front" aria-controls="arbejde">Forside</button><button class="lille" type="button" role="tab" id="fane-back" aria-controls="arbejde">Bagside</button><button class="lille" type="button" role="tab" id="fane-ark" aria-controls="arket">Færdigt trykark</button><span class="status" id="gemt" role="status" style="margin-left: auto"></span></div>
<div class="bord" id="arbejde"><div class="kort flade"><canvas id="tegning" tabindex="0" role="application" aria-label="Posens side. Vælg en ting, og flyt den med mus, finger eller piletaster."></canvas>
<div class="raekke" style="margin: 14px 0 0; justify-content: center"><button class="lille" type="button" id="fortryd">Fortryd</button><button class="lille" type="button" id="igen">Gør igen</button></div>
<p class="note" style="margin: 12px 0 0">Træk for at flytte. Træk i et hjørne for at ændre størrelsen og i den runde knap for at dreje. Klippehjørner og blå streg: her skæres, og foroven foldes posen. Orange streg: <span id="orange"></span></p><p class="note" id="bagnote" style="margin: 8px 0 0">Den sorte markering på 2 x 10 mm og frølinjen skal være på bagsiden og kan ikke flyttes.</p><p id="advarsel" role="status" class="status" style="margin: 8px 0 0; color: #B3401A"></p></div>
<div class="kort felter">
<div id="lag" class="raekke" role="group" aria-label="Ting på siden"></div>
<section id="valgt" hidden><h3 id="valgtnavn"></h3>
<div id="tekstfelter"><label>Tekst<textarea id="t-tekst" rows="3" maxlength="600"></textarea></label><label>Skrifttype<select id="t-font"></select></label><div class="raekke"><label style="flex: 1 1 110px; margin: 0">Størrelse i pt<input type="number" id="t-pt" min="3" max="300" step="0.5"></label><button class="lille" type="button" id="t-fed">Fed</button></div>
<div class="raekke" role="group" aria-label="Justering"><button class="lille" type="button" data-al="left">Venstre</button><button class="lille" type="button" data-al="center">Midt</button><button class="lille" type="button" data-al="right">Højre</button></div><span class="navn">Tekstfarve</span><div id="t-farve"></div><label class="kryds"><input type="checkbox" id="t-felt"><span>Farvet felt bag teksten</span></label><div id="feltvalg" hidden><span class="navn">Feltets farve</span><div id="f-farve"></div><span class="navn" id="f-onavn">Gennemsigtighed i procent</span><div class="drej" style="margin-bottom: 14px"><input type="range" id="f-o" min="0" max="100" step="1" aria-labelledby="f-onavn"><input type="number" id="f-otal" min="0" max="100" step="1" aria-labelledby="f-onavn"></div><label>Form<select id="f-form"></select></label><div id="f-sfelt"><span class="navn" id="f-snavn">Hjørner</span><div class="drej" style="margin-bottom: 14px"><input type="range" id="f-s" min="0" max="100" step="1" aria-labelledby="f-snavn"><input type="number" id="f-stal" min="0" max="100" step="1" aria-labelledby="f-snavn"></div></div><span class="navn" id="f-xnavn">Luft i siderne</span><div class="drej" style="margin-bottom: 14px"><input type="range" id="f-x" min="0" max="100" step="1" aria-labelledby="f-xnavn"><input type="number" id="f-xtal" min="0" max="100" step="1" aria-labelledby="f-xnavn"></div><span class="navn" id="f-ynavn">Luft over og under</span><div class="drej" style="margin-bottom: 14px"><input type="range" id="f-y" min="0" max="100" step="1" aria-labelledby="f-ynavn"><input type="number" id="f-ytal" min="0" max="100" step="1" aria-labelledby="f-ynavn"></div></div></div>
<div id="billedfelter"><p class="note" id="b-dpi"></p><div class="raekke"><button class="lille" type="button" id="b-skaer">Beskær</button><button class="lille" type="button" id="b-hel" hidden>Vis hele billedet igen</button><button class="lille" type="button" id="b-fyld">Fyld hele siden</button></div><p class="note" id="b-note" hidden>Træk i de runde punkter for at skære af. Træk i billedet for at flytte det bag rammen. Tryk på Færdig bagefter.</p><label class="kryds"><input type="checkbox" id="b-sort"><span>Lav grå og sort om til ren sort. Brug den til logoer, ikke til fotos.</span></label></div>
<span class="navn" id="drejnavn">Drej i grader</span><div class="drej"><input type="range" id="drej" min="-180" max="180" step="1" aria-labelledby="drejnavn"><input type="number" id="drejtal" min="-360" max="360" step="1" aria-labelledby="drejnavn"></div>
<div class="raekke" style="margin-top: 14px"><button class="lille" type="button" id="midt">Midt på siden</button><button class="lille" type="button" id="frem">Længere frem</button><button class="lille" type="button" id="bag">Længere tilbage</button><button class="lille" type="button" id="kopi">Kopiér</button><button class="lille" type="button" id="slet">Slet</button></div></section>
<details open id="tilfoej"><summary>Tilføj til siden</summary><div><div class="raekke"><button class="lille" type="button" id="nytekst">Tilføj tekst</button></div><span class="navn">Foto af frøet</span><div class="fotos" id="fotos"></div><p class="note">Mangler du et foto af frøet? Kontakt os, så hjælper vi: <a href="mailto:info@promoseeds.flowers?subject=Foto%20til%20${d.id}">info@promoseeds.flowers</a> eller <a href="tel:+4570203333">+45 7020 3333</a>.</p><label>Læg egen grafik op<input type="file" id="egen" accept=".jpg,.jpeg,.png,.webp,.svg,.pdf,.tif,.tiff" multiple style="display: block; margin-top: 8px; font: inherit; max-width: 100%"></label><p class="note" id="egennote" role="status">JPG, PNG, WebP, TIFF, SVG eller PDF.</p></div></details>
<details id="baggrund"><summary>Baggrundsfarve</summary><div><div id="bgfarve"></div><label class="kryds"><input type="checkbox" id="bgkant"><span>Farv helt ud til kanten, også de 4 mm i hver side.</span></label><label class="kryds"><input type="checkbox" id="bgbegge"><span>Brug samme farve på forside og bagside.</span></label></div></details>
<details><summary>Pose, frø og antal</summary><div><label>Størrelse<select id="p-size">${SIZES.map((s, i) => `<option value="${i}">${s}</option>`).join("")}</select></label><label>Frø<select id="p-seed">${seedOptions(seeds.list)}</select></label><label>Antal<input type="number" id="p-qty" min="500" max="5000000" step="1" inputmode="numeric"></label><label class="kryds" id="insetfelt"><input type="checkbox" id="p-inset"><span>Hold fotos og grafik 4 mm fra siderne.</span></label><p class="note" id="mange">Ved mere end 10.000 stk. er de yderste 4 mm i hver side altid hvide.</p></div></details>
<details open><summary>Gem og send link</summary><form id="gemform"><p class="note" style="margin-top: 14px">${who.admin ? `Skriv kundens e-mail. Kunden får en mail med et link og kan åbne designet igen med sin e-mail og lot nr. ${d.id}.` : `Du får en mail med et link. Designet åbnes igen med din e-mail og lot nr. ${d.id}.`}</p><label>E-mail<input type="email" id="email" required maxlength="254" autocomplete="off"${who.admin ? "" : " readonly"}></label><button class="knap" type="submit">Gem og send mail</button><p id="gemsvar" role="status" class="status" style="margin-top: 14px; overflow-wrap: anywhere"></p></form></details></div></div>
<div class="kort" id="arket" hidden><p class="status" id="arkstatus" role="status"></p><ul class="adv" id="arkadv"></ul><p style="margin: 14px 0"><a class="knap" id="hentpdf" hidden>Hent trykfilen som PDF</a></p><canvas id="arkbillede" role="img" aria-label="Det færdige trykark med klippehjørner" style="display: block; margin: 0 auto; max-width: 100%; max-height: 86vh"></canvas><p class="note" style="margin-top: 14px">Sådan ser trykfilen ud i CMYK. Forsiden er nederst, og bagsiden står på hovedet øverst, så den vender rigtigt, når posen er foldet.</p></div>
<script type="application/json" id="start">${JSON.stringify(boot).replace(/</g, "\\u003c")}</script><script type="module" src="/js/design.js"></script>`, { single: true, ...(who.admin ? {} : { nav: `<form action="/api/design/logud" method="post"><button type="submit">Log ud</button></form>` }) });
};

// ---- Det, der sendes ind ----
const validData = (d) => d && typeof d === "object" && !Array.isArray(d) && [0, 1, 2].includes(d.size) && typeof d.seed === "string" && /^[\w-]{1,80}$/.test(d.seed) && Number.isInteger(d.qty) && d.qty >= 500 && d.qty <= 5000000 && Array.isArray(d.front) && Array.isArray(d.back) && d.front.length + d.back.length <= 200;

async function create(request, env) {
  const f = Object.fromEntries(await request.formData()), seeds = (await seedList(env)).list;
  const bg = String(f.bg || "").split(" ").map(Number), colour = bg.length === 4 && bg.every((x) => x >= 0 && x <= 1) ? bg : [0, 0, 0, 0];
  const qty = Number(f.qty), own = qty <= COLOUR_UP_TO && colour.some(Boolean) ? colour : null;
  const d = { v: 1, size: Number(f.size), seed: String(f.seed || ""), qty, edge: f.edge === "1", same: true, bg: { front: own, back: own }, front: [], back: [] };
  if (!validData(d) || !seeds.some((s) => s.id === d.seed)) return go(request, `${LIST}?svar=fejl`);
  for (let i = 0; i < 8; i++) {
    const id = `MG-${Array.from({ length: 5 }, () => SIGNS[randomInt(SIGNS.length)]).join("")}`;
    const [row] = await db(env, (sql) => sql`insert into site_designs (id, data) values (${id}, ${JSON.stringify(d)}) on conflict (id) do nothing returning id`);
    if (row) return go(request, `/design/${id}/`);
  }
  throw new Error("intet ledigt lot nr.");
}

async function login(request, env) {
  const f = Object.fromEntries(await request.formData());
  const email = String(f.email || "").trim().toLowerCase().slice(0, 254), id = String(f.lot || "").trim().toUpperCase().replace(/^(?:MG)?[\s-]*/, "MG-").slice(0, 12);
  const no = (code) => go(request, `/design/?svar=${code}`);
  // Både netværket og e-mailen har et loft, så koden ikke kan gættes
  const ip = request.headers.get("CF-Connecting-IP") || "ukendt";
  for (const key of [`design:${ip}`, `design:${email}`]) if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key })).success) return no("vent");
  if (!LOT.test(id) || !email) return no("forkert");
  return db(env, async (sql) => {
    const [d] = await sql`select email, coalesce(locked_until > now(), false) as locked from site_designs where id = ${id} and now() is not null`;
    if (!d || d.locked || !d.email || d.email !== email) {
      if (d && !d.locked) await sql`update site_designs set locked_until = case when failed_logins >= 9 then now() + interval '15 minutes' else locked_until end,
        failed_logins = case when failed_logins >= 9 then 0 else failed_logins + 1 end where id = ${id}`;
      return no("forkert");
    }
    const token = randomBytes(32).toString("base64url");
    await sql`update site_designs set failed_logins = 0, locked_until = null where id = ${id}`;
    await sql`delete from site_design_sessions where expires_at < now()`;
    await sql`insert into site_design_sessions (token_hash, design_id, expires_at) values (${sha256(token)}, ${id}, now() + ${HOURS} * interval '1 hour')`;
    return go(request, `/design/${id}/`, { "Set-Cookie": cookie(token, HOURS * 3600) });
  });
}

const body = (email, id, link) => `Hej

Dit design af en frøpose er gemt. Åbn linket for at se det og arbejde videre:
${link}

Log ind med:
E-mail: ${email}
Lot nr.: ${id}

Promo Seeds
`;
async function share(request, env, url, who, id) {
  const { email: typed } = await request.json().catch(() => ({})), email = String(typed || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json(400, { error: "E-mailadressen ser ikke rigtig ud." });
  if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: `designmail:${id}` })).success) return json(429, { error: "Der er sendt mange mails. Vent et minut, og prøv igen." });
  const ok = await db(env, async (sql) => {
    const [d] = await sql`select email from site_designs where id = ${id} and now() is not null`;
    if (!d || (!who.admin && d.email !== email)) return false;
    if (d.email !== email) {
      await sql`update site_designs set email = ${email}, failed_logins = 0, locked_until = null where id = ${id}`;
      await sql`delete from site_design_sessions where design_id = ${id}`;
    }
    return true;
  });
  if (!ok) return json(403, { error: "Mailen kan kun sendes til den adresse, designet er gemt med." });
  const link = `${siteOf(url)}/design/`;
  try {
    await env.EMAIL.send({ from: { email: env.CONTACT_FROM, name: "Promo Seeds" }, to: email, replyTo: env.CONTACT_TO, subject: `Dit design af en frøpose, ${id}`, text: body(email, id, link) });
    return json(200, { sent: true });
  } catch (err) {
    console.error("design mail failed", err?.code, err?.message);
    return json(200, { sent: false, link });
  }
}

async function upload(request, env, id) {
  const size = Number(request.headers.get("Content-Length"));
  if (!size || size > MAX_FILE) return json(413, { error: "Billedet er for stort" });
  const data = new Uint8Array(await request.arrayBuffer());
  const ext = data[0] === 0xff && data[1] === 0xd8 ? "jpg" : data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47 ? "png" : "";
  if (!ext) return json(400, { error: "Billedet kan ikke læses" });
  if ((await env.ARKIV.list({ prefix: `design/${id}/`, limit: MAX_FILES })).objects.length >= MAX_FILES) return json(400, { error: `Der kan højst være ${MAX_FILES} billeder i et design` });
  const name = `${randomBytes(12).toString("hex")}.${ext}`;
  await env.ARKIV.put(`design/${id}/${name}`, data, { httpMetadata: { contentType: ext === "jpg" ? "image/jpeg" : "image/png" } });
  return json(200, { id: name });
}

// Frøfotos fra arkivet kopieres ind i designet. Kunden får kun den lille udgave at se, og det store foto hentes kun af admin til trykfilen.
const smallKey = (id, file) => `design/${id}/${file.slice(0, 24)}.lille.jpg`;
async function fromArchive(request, env, id) {
  const { id: photo } = await request.json().catch(() => ({}));
  if (!Object.values((await seedList(env)).hires).flat().some((p) => p.id === photo)) return json(404, { error: "Fotoet findes ikke længere" });
  if ((await env.ARKIV.list({ prefix: `design/${id}/`, limit: MAX_FILES })).objects.length >= MAX_FILES) return json(400, { error: "Der er for mange billeder i designet" });
  const [large, small] = await Promise.all([env.ARKIV.get(`${/\.tif$/.test(photo) ? "stor" : "foto"}/${photo}`), env.ARKIV.get(`lille/${photo}`)]);
  if (!large || !small) return json(404, { error: "Fotoet findes ikke længere" });
  const ext = photo.split(".").pop().replace("tif", "jpg"), name = `${randomBytes(12).toString("hex")}.ark.${ext}`;
  await Promise.all([env.ARKIV.put(`design/${id}/${name}`, large.body, { httpMetadata: { contentType: TYPE[ext] } }), env.ARKIV.put(smallKey(id, name), small.body, { httpMetadata: { contentType: "image/jpeg" } })]);
  return json(200, { id: name });
}

async function remove(request, env) {
  const id = String((await request.formData()).get("id") || "");
  if (!LOT.test(id)) return go(request, LIST);
  await db(env, (sql) => sql`delete from site_designs where id = ${id}`);
  for (;;) {
    const { objects } = await env.ARKIV.list({ prefix: `design/${id}/` });
    if (!objects.length) break;
    await env.ARKIV.delete(objects.map((o) => o.key));
  }
  return go(request, `${LIST}?svar=slettet`);
}

export async function design(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  const show = async (p, admin) => p.response(env, "da", admin);
  try {
    if (path.startsWith("/api/design/")) {
      if (method !== "GET" && request.headers.get("Origin") !== url.origin) return new Response("Forbidden", { status: 403, headers: HEADERS });
      const [, id, what, file] = path.match(/^\/api\/design\/(MG-[A-Z0-9]{5})(?:\/(fil|send|arkiv)(?:\/([^/]+))?)?$/) || [];
      if (id) {
        const who = await access(request, env, id);
        if (!who) return json(401, { error: "Du er logget ud. Log ind igen for at gemme." });
        if (method === "GET" && what === "fil" && ASSET.test(file || "")) {
          const small = file.includes(".ark.") && !who.admin, f = await env.ARKIV.get(small ? smallKey(id, file) : `design/${id}/${file}`);
          return f ? new Response(f.body, { headers: { ...HEADERS, "Cache-Control": "private, max-age=86400, immutable", "Content-Type": small ? "image/jpeg" : TYPE[file.split(".").pop()], "Content-Length": String(f.size) } }) : json(404, {});
        }
        if (method === "GET" && what === "arkiv" && file) {
          const known = Object.values((await seedList(env)).hires).flat().some((p) => p.id === file), f = known && (await env.ARKIV.get(`lille/${file}`));
          return f ? new Response(f.body, { headers: { ...HEADERS, "Content-Type": "image/jpeg", "Content-Length": String(f.size) } }) : json(404, {});
        }
        if (method === "POST" && what === "arkiv" && !file) return await fromArchive(request, env, id);
        if (method === "PUT" && what === "fil" && !file) return await upload(request, env, id);
        if (method === "POST" && what === "send") return await share(request, env, url, who, id);
        if (method === "PUT" && !what) {
          const raw = await request.text(), d = raw.length <= MAX_DATA && JSON.parse(raw);
          if (!d || !Number.isInteger(d.version) || !validData(d.data)) return json(400, { error: "Designet kunne ikke gemmes" });
          // Har en anden gemt imens, må det ikke blive overskrevet
          const [row] = await db(env, (sql) => sql`update site_designs set data = ${JSON.stringify(d.data)}, version = version + 1, updated_at = now() where id = ${id} and version = ${d.version} returning version`);
          return row ? json(200, { version: row.version }) : json(409, { error: "Designet er ændret et andet sted. Genindlæs siden for at se den nyeste udgave." });
        }
        return new Response("Not Found", { status: 404, headers: HEADERS });
      }
      if (method !== "POST") return new Response("Not Found", { status: 404, headers: HEADERS });
      if (path === "/api/design/login") return await login(request, env);
      if (path === "/api/design/logud") {
        const token = tokenOf(request);
        if (token) await db(env, (sql) => sql`delete from site_design_sessions where token_hash = ${sha256(token)}`);
        return go(request, "/design/?svar=ud", { "Set-Cookie": cookie("", 0) });
      }
      if ((await currentUser(request, env))?.role !== "admin") return new Response("Forbidden", { status: 403, headers: HEADERS });
      if (path === "/api/design/opret") return await create(request, env);
      if (path === "/api/design/slet") return await remove(request, env);
      return new Response("Not Found", { status: 404, headers: HEADERS });
    }
    if (path === LIST) {
      const user = await currentUser(request, env);
      if (!user) return toLogin(request);
      return user.role === "admin" ? await show(await listPage(user, env, url), true) : await show(notFound(user));
    }
    if (path === "/design/") return await show(loginPage(url.searchParams.get("svar"), ""));
    const id = path.match(/^\/design\/([^/]+)\/$/)?.[1]?.toUpperCase();
    if (!id) return go(request, `${path}/`);
    const who = await access(request, env, id);
    if (!who) return go(request, "/design/");
    const [d] = LOT.test(id) ? await db(env, (sql) => sql`select id, email, data, version from site_designs where id = ${id} and now() is not null`) : [];
    return d ? await show(tool(who, d, await seedList(env)), who.admin) : who.admin ? go(request, LIST) : go(request, "/design/");
  } catch (err) {
    console.error("design failed", err?.message);
    return path.startsWith("/api/") && method !== "POST" ? json(500, { error: "Noget gik galt. Prøv igen om lidt." }) : new Response("Noget gik galt. Prøv igen om lidt.", { status: 500, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
