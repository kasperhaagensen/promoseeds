// Design din frøpose: flyt, skalér og drej billeder og tekst på forsiden og bagsiden. Gemmer selv, og laver trykfilen.
import { load, nf } from "./grafiktest.js";
import { picker, readyColours, rgbOf } from "./design-farve.js";
import { BLEED, FONTS, FORMS, TO_EDGE, boxShape, boxSize, cut, whole, WHITE, LINE_PT, area, backMark, ground, layout, lineAt, lineText, panel } from "./design-side.js";
import { readTiff } from "./tiff.js";
import { build, showPdf } from "./design-pdf.js";

const $ = (id) => document.getElementById(id);
const boot = JSON.parse($("start").textContent), API = `/api/design/${boot.id}`;
const COLOUR_UP_TO = TO_EDGE, ASSET = /^[0-9a-f]{24}(\.ark)?\.(png|jpg|webp)$/, MIN_DPI = 210, MAX_PX = 3000, EDGE = 12;
const AL = ["left", "center", "right"], clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Kun det, værktøjet selv kender, kommer med fra det gemte design
const number = (v, a, b, or) => (Number.isFinite(v) ? clamp(v, a, b) : or);
const cmyk = (v) => (Array.isArray(v) && v.length === 4 ? v.map((x) => number(x, 0, 1, 0)) : null);
// Feltet bag en tekst: farve, dækning (o), form, formens størrelse (s) og luft i siderne og foroven (x og y)
const frame = (b) => ({ c: cmyk(b.c) || [0, 0, 0, 0], o: number(b.o, 0, 1, 1), f: Object.hasOwn(FORMS, b.f) ? b.f : "rund", s: number(b.s, 0, 1, 0), x: number(b.x, 0, 5, 0.6), y: number(b.y, 0, 3, 0.3) });
const part = (v) => (Array.isArray(v) && v.length === 4 && v.every((x) => x >= 0 && x <= 1) && v[2] - v[0] > 0.001 && v[3] - v[1] > 0.001 ? v.map(Number) : null);
function thing(o) {
  const at = { x: number(o?.x, -500, 500, 30), y: number(o?.y, -500, 500, 30), r: number(o?.r, -360, 360, 0) };
  if (o?.t === "img" && ASSET.test(o.a)) return { t: "img", a: o.a, n: String(o.n || "Billede").slice(0, 80), ...at, w: number(o.w, 1, 2000, 30), h: number(o.h, 1, 2000, 30), k: Boolean(o.k), ...(part(o.cr) ? { cr: part(o.cr) } : {}), ...(o.px > 0 ? { px: number(o.px, 1, MAX_PX, 1) } : {}) };
  if (o?.t === "text") return { t: "text", s: String(o.s ?? "").slice(0, 600), f: Object.hasOwn(FONTS, o.f) ? o.f : "instrument", b: Boolean(o.b), p: number(o.p, 3, 300, 14), c: cmyk(o.c) || [0, 0, 0, 1], al: AL.includes(o.al) ? o.al : "center", ...at, ...(o.box ? { box: frame(o.box) } : {}) };
  return null;
}
const clean = (d) => ({ v: 1, size: d.size, seed: d.seed, qty: d.qty, inset: d.inset === true, edge: d.edge === true, same: d.same !== false, bg: { front: cmyk(d.bg?.front), back: cmyk(d.bg?.back) }, front: d.front.map(thing).filter(Boolean), back: d.back.map(thing).filter(Boolean) });

// crop: er vi ved at beskære det valgte billede?
let crop = false;
let data = clean(boot.data), side = "front", sel = null, tab = "front", version = boot.version;
const images = new Map(), broken = new Set(), chosen = () => data[side][sel] || null, seed = () => boot.seeds.find((s) => s.id === data.seed);

// ---- Gem og fortryd ----
let saved = JSON.stringify(data), last = saved, timer, saving = null, stuck = false;
const undo = [], redo = [], say = (t) => { $("gemt").textContent = t; };
function commit() {
  const now = JSON.stringify(data);
  if (now === last) return;
  undo.push(last); if (undo.length > 100) undo.shift();
  redo.length = 0; last = now;
  later(); buttons();
}
const later = () => { clearTimeout(timer); if (!stuck) { say("Gemmer …"); timer = setTimeout(save, 1500); } };
async function save() {
  clearTimeout(timer);
  if (saving) { await saving; }
  if (stuck) return false;
  const now = JSON.stringify(data);
  if (now === saved) { say("Gemt"); return true; }
  say("Gemmer …");
  saving = (async () => {
    try {
      const r = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version, data }) }), a = await r.json().catch(() => ({}));
      if (r.ok) { version = a.version; saved = now; say("Gemt"); return true; }
      stuck = r.status === 409 || r.status === 401;
      say(a.error || "Designet kunne ikke gemmes");
      if (!stuck) timer = setTimeout(save, 15000);
    } catch { say("Ingen forbindelse. Prøver igen om lidt."); timer = setTimeout(save, 8000); }
    return false;
  })();
  const ok = await saving;
  saving = null;
  // Er der rettet imens, gemmes det også
  return ok && JSON.stringify(data) !== saved ? save() : ok;
}
addEventListener("beforeunload", (e) => { if (JSON.stringify(data) !== saved) e.preventDefault(); });
document.addEventListener("visibilitychange", () => { if (document.hidden && JSON.stringify(data) !== saved && !saving) save(); });
function step(from, to) {
  commit();
  if (!from.length) return;
  to.push(last); last = from.pop(); data = JSON.parse(last);
  if (!chosen()) sel = null;
  later(); everything();
}

// ---- Tegningen ----
const canvas = $("tegning"), g = canvas.getContext("2d", { willReadFrequently: true });
let k = 4, dpr = 1, guide = {}, dark = false, drawing = 0, notes = [];
const local = (o, x, y) => { const a = (-o.r * Math.PI) / 180, dx = x - o.x, dy = y - o.y; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; };
const world = (o, x, y) => { const a = (o.r * Math.PI) / 180; return [o.x + x * Math.cos(a) - y * Math.sin(a), o.y + x * Math.sin(a) + y * Math.cos(a)]; };
const boxes = new WeakMap(), boxOf = (o) => (o.t === "img" ? o : boxes.get(o) || { w: 10, h: 5 });
const bgOf = (s) => (data.qty <= COLOUR_UP_TO ? data.bg[s] : null);

async function image(a) {
  if (images.has(a) || broken.has(a)) return;
  try {
    const r = await fetch(`${API}/fil/${a}`);
    if (!r.ok) throw new Error(String(r.status));
    const b = await createImageBitmap(await r.blob());
    // Store fotos fra arkivet skaleres ned til det, der kan bruges i tryk
    images.set(a, Math.max(b.width, b.height) > MAX_PX ? await createImageBitmap(onCanvas(b, b.width, b.height)) : b);
  } catch (e) { console.error(a, e); broken.add(a); }
}
async function paint(c, s, ghost) {
  const a = area(data), { w, h } = panel(data), shapes = await Promise.all(data[s].map((o) => (o.t === "text" ? layout(o) : image(o.a))));
  return () => {
    const things = () => data[s].forEach((o, i) => {
      c.save(); c.translate(o.x, o.y); c.rotate((o.r * Math.PI) / 180);
      if (o.t === "text") { const sh = shapes[i]; if (sh) {
        const b = boxSize(o, sh);
        boxes.set(o, b);
        if (o.box?.o > 0) { c.save(); c.globalAlpha *= o.box.o; c.fillStyle = rgbOf(o.box.c); c.fill(boxShape(o.box, b.w, b.h).path); c.restore(); }
        c.fillStyle = rgbOf(o.c); c.fill(sh.path);
      } }
      else if (images.get(o.a)) { c.imageSmoothingQuality = "high"; const i = images.get(o.a), [l, t, r, b] = cut(o); c.drawImage(i, l * i.width, t * i.height, (r - l) * i.width, (b - t) * i.height, -o.w / 2, -o.h / 2, o.w, o.h); }
      else { c.fillStyle = "#DCE6D6"; c.fillRect(-o.w / 2, -o.h / 2, o.w, o.h); }
      c.restore();
    });
    if (ghost) { c.save(); c.globalAlpha = 0.22; things(); c.restore(); }
    c.fillStyle = "#FFFFFF"; c.fillRect(0, 0, w, h + BLEED);
    if (bgOf(s)) { c.fillStyle = rgbOf(bgOf(s)); c.fillRect(...ground(data)); }
    c.save(); c.beginPath(); c.rect(...a); c.clip();
    things();
    c.restore();
  };
}
// Hvor lyst er der under frølinjen og den sorte markering?
function tones(c, at, [x, y, w, h]) {
  const d = c.getImageData(...at(x, y), Math.max(1, Math.round(w * at.k)), Math.max(1, Math.round(h * at.k))).data, out = [];
  for (let i = 0; i < d.length; i += 4) out.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
  return out;
}
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
function fixed(c, at, l) {
  const list = tones(c, at, [l.x - l.w / 2, l.y - 1.7, l.w, 2.2]), m = tones(c, at, backMark(data)), out = [];
  const white = mean(list) < 115;
  if (list.filter((v) => (white ? v > 140 : v < 110)).length > list.length * 0.15) out.push("Baggrunden er urolig bag frølinjen på bagsiden, så den kan være svær at læse. Hold området ens lyst eller ens mørkt.");
  if (mean(m) < 90) out.push("Baggrunden er mørk bag den sorte markering nederst til højre på bagsiden, så trykmaskinen måske ikke kan se den. Hold området lyst.");
  return { white, notes: out };
}
function drawFixed(c, white, l) {
  c.fillStyle = "#000000"; c.fillRect(...backMark(data));
  c.fillStyle = white ? "#FFFFFF" : "#000000"; c.textAlign = "center"; c.font = `${(LINE_PT * 25.4) / 72}px Verdana, 'DejaVu Sans', sans-serif`;
  c.fillText(lineText(boot.id), l.x, l.y, l.w);
}

function fit() {
  const { w, h } = panel(data), box = canvas.parentElement, css = getComputedStyle(box), wide = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), W = w + 2 * EDGE, H = h + 2 * EDGE;
  const shown = Math.min(wide / W, (Math.max(420, innerHeight) * 0.72) / H);
  dpr = Math.min(2, devicePixelRatio || 1); k = shown;
  canvas.style.width = `${W * shown}px`; canvas.style.height = `${H * shown}px`;
  const px = [Math.round(W * shown * dpr), Math.round(H * shown * dpr)];
  if (canvas.width !== px[0] || canvas.height !== px[1]) [canvas.width, canvas.height] = px;
}
// Hjørner og drejeknap holdes inden for tegningen, også når billedet er større end posen
const inside = ([x, y]) => { const { w, h } = panel(data), m = EDGE - 2.5; return [clamp(x, -m, w + m), clamp(y, -m, h + m)]; };
function handles(o) {
  const b = boxOf(o), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x, y, at: inside(world(o, (x * b.w) / 2, (y * b.h) / 2)) }));
  return { corners, turn: inside(world(o, 0, -b.h / 2 - 22 / k)) };
}
const cutHandles = (o) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]].map(([x, y]) => ({ x, y, at: inside(world(o, (x * o.w) / 2, (y * o.h) / 2)) }));
async function draw() {
  const mine = ++drawing, now = side, put = await paint(g, now, true), seedLine = await lineAt(data, boot.id);
  if (mine !== drawing) return;
  fit();
  const { w, h } = panel(data), K = k * dpr;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#E3E9DF"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(K, 0, 0, K, EDGE * K, EDGE * K);
  put();
  if (now === "back") {
    const at = Object.assign((x, y) => [Math.round((x + EDGE) * K), Math.round((y + EDGE) * K)], { k: K }), f = fixed(g, at, seedLine);
    dark = f.white; drawFixed(g, f.white, seedLine);
  }
  const line = (colour, dash, px) => { g.strokeStyle = colour; g.setLineDash(dash.map((d) => d / k)); g.lineWidth = px / k; };
  // Klippehjørner som i trykfilen. Foroven viser de folden.
  const from = BLEED + 0.5, to = from + 5;
  line("#14251B", [], 1.5); g.beginPath();
  for (const x of [0, w]) { g.moveTo(x, -from); g.lineTo(x, -to); g.moveTo(x, h + from); g.lineTo(x, h + to); }
  for (const y of [0, h]) { g.moveTo(-from, y); g.lineTo(-to, y); g.moveTo(w + from, y); g.lineTo(w + to, y); }
  g.stroke();
  line("#1565C0", [], 1.2); g.strokeRect(0, 0, w, h);
  line("#E07A1F", [6, 4], 1.2); g.strokeRect(WHITE, WHITE, w - 2 * WHITE, h - 2 * WHITE);
  line("#C2185B", [3, 3], 1.2); g.beginPath();
  if (guide.x) { g.moveTo(w / 2, -EDGE); g.lineTo(w / 2, h + EDGE); }
  if (guide.y) { g.moveTo(-EDGE, h / 2); g.lineTo(w + EDGE, h / 2); }
  g.stroke();
  const o = chosen();
  if (o && crop) {
    const all = whole(o), img = images.get(o.a);
    g.save(); g.translate(o.x, o.y); g.rotate((o.r * Math.PI) / 180);
    // Det, der skæres væk, ses svagt
    if (img) { g.save(); g.beginPath(); g.rect(all.x, all.y, all.w, all.h); g.rect(-o.w / 2, -o.h / 2, o.w, o.h); g.clip("evenodd"); g.globalAlpha = 0.45; g.drawImage(img, all.x, all.y, all.w, all.h); g.restore(); }
    line("#FFFFFF", [], 4); g.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h);
    line("#D9622B", [], 2); g.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h);
    g.restore(); line("#D9622B", [], 2); g.fillStyle = "#FFFFFF";
    for (const c of cutHandles(o)) { g.beginPath(); g.arc(...c.at, 7 / k, 0, 7); g.fill(); g.stroke(); }
  } else if (o) {
    const b = boxOf(o), hs = handles(o), top = world(o, 0, -b.h / 2);
    line("#14251B", [], 1.5); g.save(); g.translate(o.x, o.y); g.rotate((o.r * Math.PI) / 180); g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
    g.beginPath(); g.moveTo(...inside(top)); g.lineTo(...hs.turn); g.stroke();
    g.fillStyle = "#FFFFFF";
    for (const c of hs.corners) { g.beginPath(); g.rect(c.at[0] - 6 / k, c.at[1] - 6 / k, 12 / k, 12 / k); g.fill(); g.stroke(); }
    g.fillStyle = "#D9622B"; g.beginPath(); g.arc(...hs.turn, 8 / k, 0, 7); g.fill(); g.stroke();
  }
  g.setLineDash([]);
  checks();
}

// ---- Advarsler ----
// px: bredden på det store foto, når kunden kun har den lille udgave
const dpiOf = (o) => { const i = images.get(o.a); return i ? (boot.admin ? i.width : o.px || i.width) * (cut(o)[2] - cut(o)[0]) / (o.w / 25.4) : 0; };
async function warnings(s) {
  const out = [], { w, h } = panel(data);
  for (const o of data[s]) {
    if (o.t === "img") {
      if (broken.has(o.a)) out.push(`Billedet ${o.n} kunne ikke hentes. Slet det, og læg det ind igen.`);
      else if (images.get(o.a) && dpiOf(o) < MIN_DPI) out.push(`${o.n} er kun ${Math.round(dpiOf(o))} DPI i denne størrelse og bliver uskarpt i tryk. Gør billedet mindre, eller brug et større billede.`);
      continue;
    }
    const l = await layout(o).catch(() => null), short = o.s.replace(/\s+/g, " ").slice(0, 24) || "Tom tekst";
    if (!l) { out.push("En skrifttype kunne ikke hentes. Genindlæs siden."); continue; }
    if (l.missing.length) out.push(`Skrifttypen i "${short}" har ikke tegnet ${l.missing.join(" ")}, så det kommer ikke med.`);
    if (!l.ops.length) continue;
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => world(o, (x * l.w) / 2, (y * l.h) / 2));
    if (c.some(([x, y]) => x < WHITE - 0.5 || x > w - WHITE + 0.5 || y < 1.5 || y > h - 1.5)) out.push(`Teksten "${short}" går tæt på eller ud over kanten og kan blive skåret af.`);
  }
  if (s === "back") {
    const c = new OffscreenCanvas(Math.ceil(w * 6), Math.ceil((h + BLEED) * 6)), x = c.getContext("2d", { willReadFrequently: true }), put = await paint(x, s, false);
    x.setTransform(6, 0, 0, 6, 0, 0); put();
    const f = fixed(x, Object.assign((a, b) => [Math.round(a * 6), Math.round(b * 6)], { k: 6 }), await lineAt(data, boot.id));
    dark = f.white; out.push(...f.notes);
  }
  return out;
}
let checking;
function checks() {
  clearTimeout(checking);
  checking = setTimeout(async () => {
    const now = side, list = await warnings(now);
    if (now !== side) return;
    const text = list.join(" ");
    if ($("advarsel").textContent !== text) $("advarsel").textContent = text;
    const o = chosen();
    if (o?.t === "img") $("b-dpi").textContent = images.get(o.a) ? `${nf(o.w, 1)} x ${nf(o.h, 1)} mm, ${Math.round(dpiOf(o))} DPI. Der skal være mindst ${MIN_DPI}, og helst 300.` : "";
  }, 250);
}

// ---- Felterne ----
let textColour, bgColour, boxColour;
const SLIDES = { o: [100, 1], s: [100, 0], x: [20, 0], y: [100 / 3, 0] };
const setField = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
const nameOf = (o) => (o.t === "text" ? o.s.replace(/\s+/g, " ").trim().slice(0, 18) || "Tom tekst" : o.n.slice(0, 18));
function buttons() {
  $("fortryd").disabled = !undo.length && JSON.stringify(data) === last; $("igen").disabled = !redo.length;
}
function fields() {
  const o = chosen();
  if (o?.t !== "img") crop = false;
  $("valgt").hidden = !o;
  for (const s of ["front", "back", "ark"]) $(`fane-${s}`).setAttribute("aria-selected", String(tab === s));
  $("arbejde").hidden = tab === "ark"; $("arket").hidden = tab !== "ark"; $("bagnote").hidden = side !== "back";
  const list = data[side];
  if ($("lag").children.length !== list.length || [...$("lag").children].some((b, i) => b.textContent !== nameOf(list[i]))) {
    $("lag").replaceChildren(...list.map((x, i) => { const b = document.createElement("button"); b.type = "button"; b.className = "lille"; b.textContent = nameOf(x); b.addEventListener("click", () => select(i)); return b; }));
  }
  [...$("lag").children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === sel)));
  $("lag").hidden = !list.length;
  buttons();
  setField("p-size", data.size); setField("p-seed", data.seed); setField("p-qty", data.qty);
  $("p-inset").checked = data.inset; $("insetfelt").hidden = data.qty > TO_EDGE; $("mange").hidden = data.qty <= TO_EDGE; $("orange").textContent = data.qty <= TO_EDGE ? "hold tekst inden for den." : "tryk skal være inden for den."; $("bgbegge").checked = data.same; $("bgkant").checked = data.edge;
  $("baggrund").hidden = data.qty > COLOUR_UP_TO;
  bgColour?.set(data.bg[side]);
  if (!o) return;
  const text = o.t === "text";
  $("valgtnavn").textContent = text ? "Tekst" : o.n;
  $("tekstfelter").hidden = !text; $("billedfelter").hidden = text;
  if (text) {
    setField("t-tekst", o.s); $("t-font").value = o.f; setField("t-pt", Number(o.p.toFixed(1)));
    $("t-fed").disabled = !FONTS[o.f][1]; $("t-fed").setAttribute("aria-pressed", String(Boolean(o.b && FONTS[o.f][1])));
    document.querySelectorAll("[data-al]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.al === o.al)));
    textColour?.set(o.c);
    const b = o.box;
    $("t-felt").checked = Boolean(b); $("feltvalg").hidden = !b;
    if (b) {
      boxColour?.set(b.c); $("f-form").value = b.f;
      $("f-sfelt").hidden = !FORMS[b.f].size; $("f-snavn").textContent = FORMS[b.f].size;
      for (const [key, [k, flip]] of Object.entries(SLIDES)) { const v = Math.round((flip ? 1 - b[key] : b[key]) * k); $(`f-${key}`).value = v; setField(`f-${key}tal`, v); }
    }
  } else {
    $("b-sort").checked = Boolean(o.k);
    $("b-skaer").textContent = crop ? "Færdig" : "Beskær"; $("b-skaer").setAttribute("aria-pressed", String(crop)); $("b-hel").hidden = !o.cr; $("b-note").hidden = !crop;
  }
  $("drej").value = o.r; setField("drejtal", Math.round(o.r * 10) / 10);
  $("frem").disabled = sel === list.length - 1; $("bag").disabled = sel === 0;
}
const everything = () => { fields(); draw().catch(console.error); };
const edit = (run) => { const o = chosen(); if (o) { run(o); everything(); } };
const done = (run) => { edit(run); commit(); };
function select(i) { sel = i; crop = false; everything(); }
function add(o) { crop = false; data[side].push(o); sel = data[side].length - 1; commit(); everything(); canvas.focus({ preventScroll: true }); }

// ---- Mus, finger og taster ----
const point = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / k - EDGE, (e.clientY - r.top) / k - EDGE]; };
const close = (a, b, px) => Math.hypot(a[0] - b[0], a[1] - b[1]) * k <= px;
const hit = ([x, y]) => data[side].findLastIndex((o) => { const b = boxOf(o), [a, c] = local(o, x, y), m = 5 / k; return Math.abs(a) <= b.w / 2 + m && Math.abs(c) <= b.h / 2 + m; });
function grab(p, reach) {
  const o = chosen();
  if (!o) return null;
  if (crop) {
    const c = cutHandles(o).find((h) => close(p, h.at, reach)), [x, y] = local(o, ...p);
    return c ? { kind: "cut", c } : Math.abs(x) <= o.w / 2 && Math.abs(y) <= o.h / 2 ? { kind: "pan" } : null;
  }
  const hs = handles(o);
  if (close(p, hs.turn, reach)) return { kind: "turn" };
  const c = hs.corners.find((h) => close(p, h.at, reach));
  return c && { kind: "size", c };
}
const level = (r) => { const v = ((((r + 180) % 360) + 360) % 360) - 180; return v === -180 ? 180 : v; };
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (e.button || drag) return;
  e.preventDefault(); canvas.focus({ preventScroll: true });
  const p = point(e), way = grab(p, e.pointerType === "mouse" ? 12 : 24);
  if (!way) { const i = hit(p); if (i !== sel) select(i < 0 ? null : i); }
  const o = chosen();
  if (!o) return;
  const b = boxOf(o);
  drag = { ...(way || { kind: "move" }), id: e.pointerId, p, from: { ...o }, b: { w: b.w, h: b.h } };
  // Det modsatte hjørne står stille, når man trækker
  if (drag.kind === "size") { drag.anchor = world(o, (-drag.c.x * b.w) / 2, (-drag.c.y * b.h) / 2); drag.reach = [p[0] - drag.anchor[0], p[1] - drag.anchor[1]]; }
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const p = point(e);
  if (!drag) { const way = grab(p, 12); canvas.style.cursor = way ? (way.kind === "turn" || way.kind === "pan" ? "grab" : way.kind === "cut" ? "crosshair" : "nwse-resize") : hit(p) >= 0 ? "move" : ""; return; }
  if (e.pointerId !== drag.id) return;
  const o = chosen(), { from, b } = drag, { w, h } = panel(data);
  if (drag.kind === "move") {
    o.x = clamp(from.x + p[0] - drag.p[0], -500, 500); o.y = clamp(from.y + p[1] - drag.p[1], -500, 500);
    guide = { x: Math.abs(o.x - w / 2) * k < 6 && !e.altKey, y: Math.abs(o.y - h / 2) * k < 6 && !e.altKey };
    if (guide.x) o.x = w / 2;
    if (guide.y) o.y = h / 2;
  } else if (drag.kind === "pan") {
    // Rammen står stille, og billedet flyttes bag den
    const all = whole(from), [l, t, r, d] = cut(from), a = local({ ...from, x: 0, y: 0 }, p[0] - drag.p[0], p[1] - drag.p[1]), x = clamp(-a[0] / all.w, -l, 1 - r), y = clamp(-a[1] / all.h, -t, 1 - d);
    o.cr = [l + x, t + y, r + x, d + y];
  } else if (drag.kind === "cut") {
    const all = whole(from), a = local({ ...from, x: 0, y: 0 }, p[0] - drag.p[0], p[1] - drag.p[1]), { x: sx, y: sy } = drag.c, least = 3;
    let [x0, x1, y0, y1] = [-from.w / 2, from.w / 2, -from.h / 2, from.h / 2];
    if (sx < 0) x0 = clamp(x0 + a[0], all.x, x1 - least); if (sx > 0) x1 = clamp(x1 + a[0], x0 + least, all.x + all.w);
    if (sy < 0) y0 = clamp(y0 + a[1], all.y, y1 - least); if (sy > 0) y1 = clamp(y1 + a[1], y0 + least, all.y + all.h);
    [o.x, o.y] = world(from, (x0 + x1) / 2, (y0 + y1) / 2); o.w = x1 - x0; o.h = y1 - y0;
    o.cr = [(x0 - all.x) / all.w, (y0 - all.y) / all.h, (x1 - all.x) / all.w, (y1 - all.y) / all.h].map((v) => clamp(v, 0, 1));
  } else if (drag.kind === "turn") {
    const a = (q) => (Math.atan2(q[1] - from.y, q[0] - from.x) * 180) / Math.PI;
    let r = level(from.r + a(p) - a(drag.p));
    if (e.shiftKey) r = Math.round(r / 15) * 15;
    else { const near = Math.round(r / 45) * 45; if (Math.abs(r - near) < 2) r = near; }
    o.r = level(Math.round(r * 10) / 10);
  } else {
    const [vx, vy] = drag.reach, dot = ((p[0] - drag.anchor[0]) * vx + (p[1] - drag.anchor[1]) * vy) / (vx * vx + vy * vy || 1);
    const low = o.t === "text" ? 3 / from.p : 2 / Math.min(from.w, from.h), high = o.t === "text" ? 300 / from.p : 2000 / Math.max(from.w, from.h), f = clamp(dot, low, high);
    if (o.t === "text") o.p = from.p * f; else { o.w = from.w * f; o.h = from.h * f; }
    const a = (o.r * Math.PI) / 180, x = (drag.c.x * b.w * f) / 2, y = (drag.c.y * b.h * f) / 2;
    o.x = drag.anchor[0] + x * Math.cos(a) - y * Math.sin(a); o.y = drag.anchor[1] + x * Math.sin(a) + y * Math.cos(a);
  }
  everything();
});
for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, (e) => { if (drag?.id === e.pointerId) { drag = null; guide = {}; commit(); everything(); } });
canvas.addEventListener("dblclick", () => { if (chosen()?.t === "text") { $("t-tekst").focus(); $("t-tekst").select(); } else if (chosen()) { crop = true; everything(); } });
canvas.addEventListener("keydown", (e) => {
  const far = e.shiftKey ? 5 : 0.5, d = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] }[e.key];
  if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) { e.preventDefault(); return /y/i.test(e.key) || e.shiftKey ? step(redo, undo) : step(undo, redo); }
  if (!chosen()) return;
  if (d) { e.preventDefault(); edit((o) => { o.x = clamp(o.x + d[0], -500, 500); o.y = clamp(o.y + d[1], -500, 500); }); }
  if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); }
  if (crop && (e.key === "Escape" || e.key === "Enter")) { e.preventDefault(); crop = false; everything(); return; }
  if (e.key === "Escape") select(null);
});
canvas.addEventListener("keyup", commit);
const remove = () => { if (!chosen()) return; data[side].splice(sel, 1); sel = null; commit(); everything(); };

// ---- Billeder ind ----
const toBlob = (c, type) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("billede"))), type, 0.93));
function onCanvas(src, w, h) {
  const f = Math.min(1, MAX_PX / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * f)); c.height = Math.max(1, Math.round(h * f));
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
async function raster(file) {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const { doc, open } = await load(file), pdf = await open(), p = await pdf.getPage(1), flat = p.getViewport({ scale: 1 }), viewport = p.getViewport({ scale: MAX_PX / Math.max(flat.width, flat.height) }), c = document.createElement("canvas");
    c.width = Math.ceil(viewport.width); c.height = Math.ceil(viewport.height);
    await p.render({ canvas: c, canvasContext: c.getContext("2d", { willReadFrequently: true }), viewport, background: "rgba(0,0,0,0)" }).promise;
    // Klippehjørner og luft uden for det færdige mål kommer ikke med
    const t = doc.getPage(0).getTrimBox(), m = viewport.transform, r = [[t.x, t.y], [t.x + t.width, t.y + t.height]].flatMap(([a, b]) => [a * m[0] + b * m[2] + m[4], a * m[1] + b * m[3] + m[5]]), x = clamp(Math.round(Math.min(r[0], r[2])), 0, c.width - 1), y = clamp(Math.round(Math.min(r[1], r[3])), 0, c.height - 1);
    const out = document.createElement("canvas"); out.width = clamp(Math.round(Math.abs(r[2] - r[0])), 1, c.width - x); out.height = clamp(Math.round(Math.abs(r[3] - r[1])), 1, c.height - y);
    out.getContext("2d", { willReadFrequently: true }).drawImage(c, -x, -y);
    pdf.loadingTask.destroy();
    return { c: out, pure: true };
  }
  if (/\.svg$/i.test(file.name) || file.type === "image/svg+xml") {
    const url = URL.createObjectURL(file.type ? file : new Blob([file], { type: "image/svg+xml" })), i = new Image();
    try {
      i.src = url; await i.decode();
      const w = i.naturalWidth || 300, h = i.naturalHeight || 300, f = MAX_PX / Math.max(w, h);
      i.width = w * f; i.height = h * f;
      return { c: onCanvas(i, w * f, h * f), pure: true };
    } finally { URL.revokeObjectURL(url); }
  }
  if (/\.tiff?$/i.test(file.name) || file.type === "image/tiff") return { c: (await readTiff(file, MAX_PX)).c, pure: false };
  const b = await createImageBitmap(file);
  return { c: onCanvas(b, b.width, b.height), pure: false };
}
async function insert(file, name) {
  const note = (t) => { $("egennote").textContent = t; }, where = side;
  window.optaget = true;
  note(`Lægger ${name} op …`);
  try {
    let r;
    try { r = await raster(file); } catch (e) { console.error(e); return note(e.known ? e.message : `${name} kan ikke læses. Brug JPG, PNG, WebP, TIFF, SVG eller PDF.`); }
    const px = r.c.getContext("2d").getImageData(0, 0, r.c.width, r.c.height).data;
    let clear = false;
    for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 255;
    const blob = await toBlob(r.c, clear || r.pure ? "image/png" : "image/jpeg"), a = await fetch(`${API}/fil`, { method: "PUT", body: blob }), j = await a.json().catch(() => ({}));
    if (!a.ok) return note(j.error || "Billedet kunne ikke lægges op. Prøv igen.");
    images.set(j.id, await createImageBitmap(r.c));
    const { w, h } = panel(data), f = Math.min((w - 2 * WHITE - 4) / r.c.width, (h * 0.6) / r.c.height), o = { t: "img", a: j.id, n: name.replace(/\.\w+$/, "").slice(0, 80), x: w / 2, y: h / 2, r: 0, w: r.c.width * f, h: r.c.height * f, k: r.pure };
    if (where !== side) { data[where].push(o); commit(); everything(); } else add(o);
    note(`${name} er lagt ind.`);
  } catch (e) { console.error(e); note("Billedet kunne ikke lægges op. Prøv igen."); } finally { window.optaget = false; }
}
async function insertArchive(p) {
  const note = (t) => { $("egennote").textContent = t; }, where = side;
  note(`Lægger ${p.name} ind …`);
  const r = await fetch(`${API}/arkiv`, { method: "POST", body: JSON.stringify({ id: p.id }) }), j = await r.json().catch(() => ({}));
  if (!r.ok) return note(j.error || "Fotoet kunne ikke hentes. Prøv igen.");
  await image(j.id);
  const i = images.get(j.id);
  if (!i) return note("Fotoet kunne ikke hentes. Prøv igen.");
  const { w, h } = panel(data), f = Math.min((w - 2 * WHITE - 4) / i.width, (h * 0.6) / i.height), px = p.w ? Math.round(p.w * Math.min(1, MAX_PX / Math.max(p.w, p.h))) : i.width;
  const o = { t: "img", a: j.id, n: p.name.slice(0, 80), x: w / 2, y: h / 2, r: 0, w: i.width * f, h: i.height * f, k: false, px };
  if (where !== side) { data[where].push(o); commit(); everything(); } else add(o);
  note(`${p.name} er lagt ind.`);
}
// Fotoets bredde i punkter. Kendes den ikke i forvejen, måles den på selve fotoet.
const widths = new Map();
function widthOf(p) {
  if (p.w) return p.w;
  if (!widths.has(p.url)) { const i = new Image(); i.src = p.url; widths.set(p.url, i.decode().then(() => i.naturalWidth, () => { widths.delete(p.url); return 0; })); }
  return widths.get(p.url);
}
// Kun fotos, der holder mindst 210 DPI, når de fylder trykbredden på den valgte pose
let looking = 0;
async function photos() {
  const mine = ++looking, s = seed(), all = s ? [...(s.foto ? [{ url: s.foto, small: s.foto, name: s.navn }] : []), ...(boot.hires[s.id] || []).map((p) => ({ id: p.id, url: `${API}/arkiv/${p.id}`, small: `${API}/arkiv/${p.id}`, name: p.navn, w: p.b, h: p.h }))] : [];
  const need = ((panel(data).w - 2 * WHITE) / 25.4) * MIN_DPI, wide = await Promise.all(all.map(widthOf)), list = all.filter((_, i) => wide[i] >= need);
  if (mine !== looking) return;
  $("fotos").replaceChildren(...list.map((p) => {
    const b = document.createElement("button"), i = document.createElement("img");
    b.type = "button"; b.title = b.ariaLabel = `Læg fotoet ${p.name} ind`; i.src = p.small; i.alt = ""; b.append(i);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { if (p.id) return await insertArchive(p); const r = await fetch(p.url); if (!r.ok) throw new Error(String(r.status)); await insert(await r.blob(), p.name); } catch (e) { console.error(e); $("egennote").textContent = "Fotoet kunne ikke hentes. Prøv igen."; } finally { b.disabled = false; }
    });
    return b;
  }));
  if (!list.length) $("fotos").textContent = `${all.length ? "Vi har ikke et foto af dette frø, der er stort nok til denne pose." : "Der er ikke noget foto af dette frø endnu."}${boot.admin ? ` Læg et foto på mindst ${Math.ceil(need)} punkter i bredden op i fotoarkivet, så kommer det frem her.` : ""}`;
}

// ---- Trykarket ----
let link = "", sheet = 0;
async function show(t) {
  commit(); tab = t; sel = null; crop = false;
  if (t !== "ark") { side = t; everything(); return; }
  fields();
  const mine = ++sheet, status = (x) => { $("arkstatus").textContent = x; };
  status("Laver trykfilen …"); $("hentpdf").hidden = true; $("arkadv").replaceChildren(); $("arkbillede").hidden = true;
  try {
    const used = [...data.front, ...data.back].filter((o) => o.t === "img");
    for (const o of used) broken.delete(o.a);
    await Promise.all(used.map((o) => image(o.a)));
    // En trykfil må ikke mangle et billede, uden at det bliver opdaget
    const lost = used.filter((o) => !images.has(o.a));
    if (mine !== sheet) return;
    if (lost.length) return status(`Trykfilen blev ikke lavet, fordi billedet ${lost[0].n} ikke kunne hentes. Prøv igen, eller slet det, og læg det ind igen.`);
    const list = [...(await warnings("front")).map((x) => `Forside: ${x}`), ...(await warnings("back")).map((x) => `Bagside: ${x}`)];
    if (!data.front.length && !bgOf("front")) list.unshift("Forsiden er tom.");
    if (!data.back.length && !bgOf("back")) list.push("Bagsiden har kun den sorte markering og frølinjen.");
    const file = await build({ id: boot.id, data: structuredClone(data), images, dark });
    if (mine !== sheet || tab !== "ark") return;
    await showPdf(file, $("arkbillede"));
    if (mine !== sheet || tab !== "ark") return;
    URL.revokeObjectURL(link); link = URL.createObjectURL(file);
    $("hentpdf").href = link; $("hentpdf").download = file.name; $("arkbillede").hidden = false;
    // Kunden ser arket med den lille udgave af arkivets fotos, så den fil er ikke til tryk
    const ours = !boot.admin && used.some((o) => o.a.includes(".ark."));
    $("hentpdf").hidden = ours;
    $("arkadv").replaceChildren(...list.map((x) => { const li = document.createElement("li"); li.textContent = x; return li; }));
    status(ours ? "Sådan kommer arket til at se ud. Vi laver selv trykfilen, fordi designet bruger fotos fra vores arkiv i høj opløsning." : list.length ? "Trykfilen er lavet. Se punkterne igennem først." : "Trykfilen er klar.");
  } catch (e) { console.error(e); if (mine === sheet) status("Trykfilen kunne ikke laves. Prøv igen."); }
}

// ---- Start ----
await readyColours();
for (const [id, [name]] of Object.entries(FONTS)) $("t-font").add(new Option(name, id));
textColour = picker($("t-farve"), "Tekstfarve", (v) => done((o) => { o.c = v; }));
boxColour = picker($("f-farve"), "Feltets farve", (v) => done((o) => { o.box.c = v; }));
for (const [id, { name }] of Object.entries(FORMS)) $("f-form").add(new Option(name, id));
$("t-felt").addEventListener("change", () => done((o) => { if ($("t-felt").checked) o.box = { c: [0, 0, 0, 0], o: 0.8, f: "rund", s: 0.4, x: 0.6, y: 0.3 }; else delete o.box; }));
$("f-form").addEventListener("change", () => done((o) => { o.box.f = $("f-form").value; if (!o.box.s) o.box.s = 0.4; }));
for (const [key, [k, flip]] of Object.entries(SLIDES)) for (const id of [`f-${key}`, `f-${key}tal`]) {
  $(id).addEventListener("input", () => { const v = $(id).valueAsNumber; if (Number.isFinite(v)) edit((o) => { const x = clamp(v, 0, 100) / k; o.box[key] = flip ? 1 - x : x; }); });
  $(id).addEventListener("change", () => { commit(); $(id).blur(); fields(); });
}
bgColour = picker($("bgfarve"), "Baggrundsfarve", (v) => { const c = v.some(Boolean) ? v : null; for (const s of data.same ? ["front", "back"] : [side]) data.bg[s] = c && [...c]; commit(); everything(); });
for (const s of ["front", "back", "ark"]) $(`fane-${s}`).addEventListener("click", () => show(s));
$("fortryd").addEventListener("click", () => step(undo, redo)); $("igen").addEventListener("click", () => step(redo, undo));
$("nytekst").addEventListener("click", () => { const { w, h } = panel(data); add({ t: "text", s: "Skriv din tekst", f: "bricolage", b: true, p: 14, c: [0, 0, 0, 1], al: "center", x: w / 2, y: h / 2, r: 0 }); $("t-tekst").focus(); $("t-tekst").select(); });
$("t-tekst").addEventListener("input", () => edit((o) => { o.s = $("t-tekst").value; }));
$("t-pt").addEventListener("input", () => { const v = $("t-pt").valueAsNumber; if (v >= 3 && v <= 300) edit((o) => { o.p = v; }); });
$("t-font").addEventListener("change", () => done((o) => { o.f = $("t-font").value; }));
$("t-fed").addEventListener("click", () => done((o) => { o.b = !o.b; }));
document.querySelectorAll("[data-al]").forEach((b) => b.addEventListener("click", () => done((o) => { o.al = b.dataset.al; })));
for (const id of ["drej", "drejtal"]) $(id).addEventListener("input", () => { const v = $(id).valueAsNumber; if (Number.isFinite(v)) edit((o) => { o.r = level(v); }); });
for (const id of ["t-tekst", "t-pt", "drej", "drejtal"]) $(id).addEventListener("change", () => { commit(); $(id).blur(); fields(); });
$("b-sort").addEventListener("change", () => done((o) => { o.k = $("b-sort").checked; }));
$("b-skaer").addEventListener("click", () => { crop = !crop; everything(); if (crop) { canvas.focus({ preventScroll: true }); canvas.scrollIntoView({ block: "nearest" }); } });
$("b-hel").addEventListener("click", () => done((o) => { const all = whole(o); [o.x, o.y] = world(o, all.x + all.w / 2, all.y + all.h / 2); o.w = all.w; o.h = all.h; delete o.cr; }));
$("b-fyld").addEventListener("click", () => done((o) => { const [x, y, w, h] = area(data), f = Math.max(w / o.w, h / o.h); Object.assign(o, { r: 0, w: o.w * f, h: o.h * f, x: x + w / 2, y: y + h / 2 }); data[side].splice(sel, 1); data[side].unshift(o); sel = 0; }));
$("midt").addEventListener("click", () => done((o) => { const { w, h } = panel(data); o.x = w / 2; o.y = h / 2; }));
const swap = (d) => () => { const l = data[side], to = sel + d; if (!l[to]) return; [l[sel], l[to]] = [l[to], l[sel]]; sel = to; commit(); everything(); };
$("frem").addEventListener("click", swap(1)); $("bag").addEventListener("click", swap(-1));
$("kopi").addEventListener("click", () => { const o = chosen(); if (o) add({ ...structuredClone(o), x: o.x + 3, y: o.y + 3 }); });
$("slet").addEventListener("click", remove);
$("egen").addEventListener("change", async (e) => { const list = [...e.target.files]; e.target.value = ""; for (const f of list) await insert(f, f.name); });
for (const t of ["dragover", "drop"]) canvas.addEventListener(t, (e) => e.preventDefault());
canvas.addEventListener("drop", async (e) => { for (const f of [...e.dataTransfer.files]) await insert(f, f.name); });
$("bgbegge").addEventListener("change", () => { data.same = $("bgbegge").checked; if (data.same) data.bg[side === "front" ? "back" : "front"] = data.bg[side]; commit(); everything(); });
$("bgkant").addEventListener("change", () => { data.edge = $("bgkant").checked; commit(); everything(); });
$("p-inset").addEventListener("change", () => { data.inset = $("p-inset").checked; commit(); everything(); });
$("p-seed").addEventListener("change", () => { data.seed = $("p-seed").value; commit(); photos(); });
$("p-qty").addEventListener("change", () => { const v = $("p-qty").valueAsNumber; if (Number.isInteger(v) && v >= 500 && v <= 5000000) data.qty = v; $("p-qty").value = data.qty; commit(); everything(); });
$("p-size").addEventListener("change", () => {
  // Alt følger med i forhold til posens størrelse
  const a = panel(data); data.size = Number($("p-size").value);
  const b = panel(data), f = Math.min(b.w / a.w, b.h / a.h);
  for (const s of ["front", "back"]) for (const o of data[s]) { o.x *= b.w / a.w; o.y *= b.h / a.h; if (o.t === "text") o.p = clamp(o.p * f, 3, 300); else { o.w *= f; o.h *= f; } }
  commit(); everything(); photos();
});
$("email").value = boot.email;
$("gemform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = e.submitter || $("gemform").querySelector("button"), out = (...t) => $("gemsvar").replaceChildren(...t);
  b.disabled = true; out("Gemmer …");
  try {
    commit();
    if (!(await save())) return out("Designet er ikke gemt endnu. ", $("gemt").textContent);
    const r = await fetch(`${API}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: $("email").value }) }), a = await r.json().catch(() => ({}));
    if (!r.ok) return out(a.error || "Mailen kunne ikke sendes. Prøv igen.");
    if (a.sent) return out(`Gemt. Mailen er sendt til ${$("email").value.trim()}.`);
    const l = document.createElement("a"); l.href = l.textContent = a.link;
    out("Designet er gemt, men mailen kunne ikke sendes. Send selv linket: ", l, ` og lot nr. ${boot.id}. Kunden logger ind med sin e-mail og lot nr.`);
  } catch (err) { console.error(err); out("Der er ikke forbindelse. Prøv igen."); } finally { b.disabled = false; }
});
let sized; addEventListener("resize", () => { clearTimeout(sized); sized = setTimeout(() => { if (tab !== "ark") draw(); }, 100); });
say("Gemt"); photos(); everything();
