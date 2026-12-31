// Gør filen klar: samler forside og bagside, placerer klippehjørner, sætter frøkodelinjen ind og laver PDF'en.
// Alt sker i browseren. Mål er i mm fra arkets øverste venstre hjørne, medmindre andet står der.
import { $, MM, SHEETS, T, cropMarks, findSheet, hasLot, hasSeed, inspect, load, mul, nf, start } from "./grafiktest.js";
import { ask, filled, finish, hole, without } from "./forlaeng.js";
import { oneColour, pixelsToCmyk, screenColour, toCmykFile } from "./rgb-cmyk.js";

const BLEED = 3, WHITE = 4, MARGIN = 12;
const SIDES = ["front", "back"], ALIGN = ["left", "middle", "right"];
let st = null, ready = false;

const turnBy = (deg) => { const c = Math.round(Math.cos((deg * Math.PI) / 180)), s = Math.round(Math.sin((deg * Math.PI) / 180)); return [c, s, -s, c, 0, 0]; };
const move = (x, y) => [1, 0, 0, 1, x, y];
const chain = (...m) => m.reduce(mul);
const size = () => SHEETS[st.size];
const near = (a, b, tol = 0.8) => Math.abs(a - b) <= tol;

// Åbner en side og finder det område på den, som er selve grafikken
async function source(file, n = 0, opened) {
  const { doc, open, pdflib } = opened || (await load(file));
  const page = doc.getPage(n), pdf = await open(), p = await pdf.getPage(n + 1);
  const flat = p.getViewport({ scale: 1 }), turn = flat.width > flat.height ? 90 : 0;
  // m: fra PDF'ens punkter til mm på den oprejste side
  const vp = p.getViewport({ scale: 1 / MM, rotation: (p.rotate + turn) % 360 });
  const m = vp.transform, W = vp.width, H = vp.height;
  const found = await inspect(pdflib, doc, page), hit = findSheet(page, found.lines), trim = page.getTrimBox(), media = page.getMediaBox();
  const marks = cropMarks(found.lines);
  let b = null;
  if (hit.x !== undefined) b = hit;
  else if (trim.width < media.width - MM || trim.height < media.height - MM) b = { x: trim.x, y: trim.y, w: trim.width, h: trim.height };
  else if (marks) b = marks;
  let box = { x: 0, y: 0, w: W, h: H };
  if (b) {
    const at = ([x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
    const [a, c] = [at([b.x, b.y]), at([b.x + b.w, b.y + b.h])];
    box = { x: Math.min(a[0], c[0]), y: Math.min(a[1], c[1]), w: Math.abs(a[0] - c[0]), h: Math.abs(a[1] - c[1]) };
  }
  const px = Math.min(6, 3000 / Math.max(W, H)), canvas = document.createElement("canvas");
  canvas.width = Math.ceil(W * px); canvas.height = Math.ceil(H * px);
  // Gennemsigtig, så en baggrundsfarve kan ses, hvor grafikken ikke dækker
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  await p.render({ canvas, canvasContext, viewport: p.getViewport({ scale: px / MM, rotation: (p.rotate + turn) % 360 }), background: "rgba(0,0,0,0)" }).promise;
  const text = (await p.getTextContent()).items.map((i) => i.str).join("");
  pdf.loadingTask.destroy();
  return { name: file.name, doc, page, pdflib, m, W, H, box, own: Boolean(b), view: p.view, canvas, px, file, n, rgb: found.colours.has("rgb") || found.colours.has("lab"), text, fills: [...found.fills.values()].map((f) => ({ ...f, doc })) };
}

// Tegner farverne med samme program som forhåndsvisningen og læser, hvordan de ser ud på skærmen
async function look(L, list) {
  const out = await L.PDFDocument.create(), ctx = out.context, n = Math.ceil(Math.sqrt(list.length)), page = out.addPage([n * 4, n * 4]), spaces = {}, seen = new Map();
  let body = "";
  list.forEach((c, i) => { body += `${ink(L, ctx, c, spaces, seen)} ${(i % n) * 4} ${(n - 1 - Math.floor(i / n)) * 4} 4 4 re f\n`; });
  page.node.set(L.PDFName.of("Resources"), ctx.obj({ ColorSpace: spaces }));
  page.node.set(L.PDFName.of("Contents"), ctx.register(ctx.flateStream(body)));
  const pdf = await (await load(new File([await out.save()], "farver.pdf"))).open(), p = await pdf.getPage(1), canvas = document.createElement("canvas");
  canvas.width = canvas.height = n * 4;
  await p.render({ canvas, viewport: p.getViewport({ scale: 1 }), background: "#ffffff" }).promise;
  pdf.loadingTask.destroy();
  const d = canvas.getContext("2d").getImageData(0, 0, n * 4, n * 4).data;
  return list.map((_, i) => { const at = ((Math.floor(i / n) * 4 + 2) * n * 4 + (i % n) * 4 + 2) * 4; return [d[at], d[at + 1], d[at + 2]]; });
}
// Farven som PDF-ordre. Har den sit eget farverum i filen, følger det med, f.eks. en PANTONE-farve.
function ink(L, ctx, c, spaces, seen) {
  const v = c.v.map((x) => Number(x.toFixed(4))).join(" ");
  if (!c.cs) return c.kind === "gray" ? `0 0 0 ${Number((1 - c.v[0]).toFixed(4))} k` : c.kind === "rgb" ? `${v} rg` : `${v} k`;
  if (!seen.has(c.cs)) { const key = `F${seen.size + 1}`; seen.set(c.cs, key); spaces[key] = L.PDFObjectCopier.for(c.doc.context, ctx).copy(c.cs); }
  return `/${seen.get(c.cs)} cs ${v} scn`;
}
// Finder den CMYK-blanding, som ligner farven på skærmen mest. Bruges til billeder, forløb og RGB.
let grid;
async function toCmyk(L, rgb) {
  const best = async (list) => {
    const seen = list.known || (await look(L, list));
    let top = 0, low = Infinity;
    seen.forEach((s, i) => { const cost = s.reduce((sum, x, j) => sum + (x - rgb[j]) ** 2, 0) + 2 * list[i].v.reduce((a, b) => a + b); if (cost < low) { low = cost; top = i; } });
    return list[top].v;
  };
  const cross = (lists) => lists.reduce((all, l) => all.flatMap((a) => l.map((x) => [...a, x])), [[]]).map((v) => ({ v }));
  if (!grid) {
    const tens = Array.from({ length: 11 }, (_, i) => i / 10);
    grid = cross([tens, tens, tens, [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]]);
    grid.known = await look(L, grid);
  }
  let v = await best(grid);
  for (const step of [0.05, 0.02, 0.01]) v = await best(cross(v.map((x) => [...new Set([x - step, x, x + step].map((y) => Number(Math.min(1, Math.max(0, y)).toFixed(2))))])));
  return v;
}

// Tabel fra skærmfarver til den CMYK, som ser ens ud i forhåndsvisningen. Så passer AI-billedet til en grafik i CMYK.
let screen;
async function screenTable(L) {
  if (screen) return screen;
  const N = 33, G = 9, K = 9, steps = (n) => Array.from({ length: n }, (_, i) => i / (n - 1)), list = [];
  for (const k of steps(K)) for (const c of steps(G)) for (const m of steps(G)) for (const y of steps(G)) list.push({ v: [c, m, y, k] });
  const seen = await look(L, list);
  // Skærmfarven for en blanding, regnet mellem punkterne
  const model = (v) => {
    const p = [v[3] * (K - 1), v[0] * (G - 1), v[1] * (G - 1), v[2] * (G - 1)], b = p.map((x, i) => Math.min((i ? G : K) - 2, Math.floor(x))), out = [0, 0, 0];
    for (let q = 0; q < 16; q++) {
      let f = 1, at = 0;
      for (let i = 0; i < 4; i++) { const up = (q >> i) & 1; f *= up ? p[i] - b[i] : 1 - p[i] + b[i]; at = at * (i ? G : 1) + b[i] + up; }
      if (f) for (let j = 0; j < 3; j++) out[j] += f * seen[at][j];
    }
    return out;
  };
  const table = new Float32Array(N ** 3 * 4);
  let at = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) {
    let last = null;
    for (let b = 0; b < N; b++, at += 4) {
      const goal = [r, g, b].map((x) => (x / (N - 1)) * 255), k = 0.95 * (1 - Math.max(...goal) / 255) ** 1.6;
      const v = last ? [last[0], last[1], last[2], k] : [1 - goal[0] / 255, 1 - goal[1] / 255, 1 - goal[2] / 255, k];
      // Hver af de tre farver styrer mest sin egen modfarve, så de rettes på skift
      for (let turn = 0; turn < 14; turn++) for (let i = 0; i < 3; i++) {
        const now = model(v)[i], h = v[i] > 0.5 ? -0.05 : 0.05, slope = (model(v.map((x, j) => (j === i ? x + h : x)))[i] - now) / h;
        if (slope < -5) v[i] = Math.min(1, Math.max(0, v[i] + Math.min(0.3, Math.max(-0.3, (goal[i] - now) / slope))));
      }
      last = v;
      table.set(v.map((x) => x * 255), at);
    }
    if (g % 8 === 0) await new Promise((done) => setTimeout(done));
  }
  return (screen = table);
}

// Hvilken størrelse passer grafikken bedst til, og er det et helt ark eller én side?
function guess(src) {
  let best = { cost: Infinity };
  SHEETS.forEach((s, i) => {
    for (const whole of [true, false]) {
      const h = whole ? s.h : s.h / 2;
      // En side må gerne være større end arket, men helst ikke mindre
      const off = (v, list) => Math.min(...list.map((x) => (v < x ? 3 * (x - v) : v - x)));
      const cost = off(src.box.w, [s.w, s.print, s.w + 6, s.print + 6]) + off(src.box.h, [h, h + 3, h + 6]);
      if (cost < best.cost - 0.01) best = { size: i, whole, cost };
    }
  });
  return best;
}

// Finder det punkt på grafikken, som skal ligge midt på sidens halvdel af arket
function place(side) {
  const a = st[side];
  if (!a) return;
  const s = size(), b = a.src.box, down = side === "front" ? 1 : -1, half = s.h / 2;
  a.x = b.x + b.w / 2;
  a.y = b.y + b.h / 2;
  // Ligger begge sider i filen, bruges den halvdel, som hører til siden
  if (st.joined || a.whole) a.y += (down * half) / 2;
  // Er der kun luft til beskæring ét sted, er det i bunden af siden. Toppen ligger ved folden.
  else if (!a.src.own && near(b.h - half, BLEED, 1)) a.y = b.y + half / 2;
}
const placeAll = () => { SIDES.forEach(place); reset(); };
function reset(which = ["frame", "front", "back", "line"]) { for (const k of which) st.off[k] = { x: 0, y: 0 }; }

function put(side, src, whole = false) {
  st.ext[side] = null;
  st.past = st.past.filter((p) => p.side !== side);
  st[side] = src && { src, raw: src, whole, turn: side === "back" && !st.joined && !whole ? 180 : 0 };
}

// Skifter mellem filen, som den er, og en udgave i CMYK. Placeringen bliver den samme.
async function convert() {
  const now = st, on = $("cmyk").checked, say = (t) => { $("cmyknote").textContent = t; };
  const list = SIDES.map((k) => st[k]).filter(Boolean);
  if (on && list.some((a) => a.raw.rgb && !a.raw.cmyk?.ok)) say(T("Omregner farverne til CMYK …"));
  $("lav").disabled = true;
  try {
    let left = 0;
    for (const a of list) {
      const { raw } = a;
      if (on && raw.rgb) {
        raw.cmyk ||= toCmykFile(raw.file).then(async (r) => ({ src: await source(r.file, raw.n), left: r.left }));
        const done = await raw.cmyk;
        raw.cmyk.ok = true;
        left += done.left || (done.src.rgb ? 1 : 0);
        if (st !== now || $("cmyk").checked !== on) return;
        a.src = done.src;
      } else a.src = raw;
    }
    say(!on ? "" : left ? T("Noget i filen kunne ikke omregnes. Eksportér filen i CMYK fra jeres tegneprogram i stedet.") : list.some((a) => a.raw.rgb) ? T("Farverne er omregnet. De kan se lidt anderledes ud, fordi CMYK har færre klare farver end RGB. Se filen igennem.") : "");
  } catch (e) {
    console.error(e);
    for (const a of list) { a.src = a.raw; a.raw.cmyk = null; }
    $("cmyk").checked = false;
    say(T("Farverne kunne ikke omregnes. Eksportér filen i CMYK fra jeres tegneprogram i stedet."));
  } finally {
    if (st === now) {
      // Farverne på grafikken er ændret, så kanten af AI-billedet rettes ind igen
      for (const side of SIDES) if (st.ext[side]) repair(side, st.ext[side]);
      $("lav").disabled = false;
      show();
    }
  }
}

// Fra mm på grafikken til mm på arket
function matrix(side) {
  const a = st[side], s = size(), o = st.joined ? { x: 0, y: 0 } : st.off[side], f = st.joined ? st.off.frame : { x: 0, y: 0 };
  return chain(move(-a.x - f.x, -a.y - f.y), turnBy(a.turn), move(s.w / 2 + o.x, (side === "front" ? 0.75 : 0.25) * s.h + o.y));
}
const area = (side, wide) => {
  // Er siden trukket ud over den hvide kant med AI, må kanten ikke dække den igen
  const s = size(), x = (wide ?? st.ext[side]?.wide) || !$("hvid").checked ? 0 : WHITE;
  return side === "front" ? [x, s.h / 2, s.w - 2 * x, s.h / 2 + BLEED] : [x, -BLEED, s.w - 2 * x, s.h / 2 + BLEED];
};
// Så længe hele filen ligger som ét ark, flytter man klippehjørnerne hen over grafikken. Ellers flytter man grafikken.
const framed = () => st.joined && !st.front.turn && !st.back.turn;

const texts = () => SIDES.map((k) => st[k]?.src.text || "").join(" ");
function line() {
  const nl = $("nl").value.trim().replace(/^NL[\s-–—]*/i, ""), lot = $("lot").value.trim();
  const has = { nl: hasSeed(texts()), lot: hasLot(texts()) };
  const need = { nl: !has.nl, lot: !has.lot };
  const wrong = (need.nl && nl && !/^\d{5,12}$/.test(nl)) || (need.lot && lot && !/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/.test(lot));
  const full = (!need.nl || nl) && (!need.lot || lot) && (need.nl || need.lot);
  const text = full && !wrong ? [need.nl && `NL-${nl} - Promoseeds`, need.lot && `Lot nr. ${lot}`].filter(Boolean).join(" - ") : "";
  return { need, wrong, text };
}
const white = () => $("farve").value === "hvid";
// Linjens størrelse i punkt
const pt = () => Math.min(12, Math.max(2, $("punkt").valueAsNumber || 3));
let pen;
// width: linjens rigtige bredde, når den er sat med skriften i PDF'en
function lineBox(text, width) {
  pen ||= document.createElement("canvas").getContext("2d");
  pen.font = "100px Verdana, 'DejaVu Sans', sans-serif";
  const w = width ?? ((pen.measureText(text).width / 100) * pt()) / MM, s = size(), o = st.off.line;
  const h = (0.73 * pt()) / MM;
  const x = { left: WHITE + w / 2, middle: s.w / 2, right: s.w - WHITE - w / 2 }[st.align];
  // Den sorte markering ligger øverst til venstre, så dér skal linjen ned under den
  const top = x - w / 2 < WHITE + 3 ? 8.5 : 1.5;
  return { w, h, x: x + o.x, y: top + h / 2 + o.y };
}

// Klippehjørner uden for beskæringen, og streger ud for folden
function marks() {
  const s = size(), a = BLEED + 0.5, b = a + 5, out = [];
  for (const x of [0, s.w]) out.push([x, -a, x, -b], [x, s.h + a, x, s.h + b]);
  for (const y of [0, s.h / 2, s.h]) out.push([-a, y, -b, y], [s.w + a, y, s.w + b, y]);
  return out;
}

let view = null;
function show() {
  const s = size(), c = $("ark"), g = c.getContext("2d");
  if (framed()) {
    // Udsnittet følger grafikken, så det står stille, mens klippehjørnerne flyttes
    const m = matrix("front"), src = st.front.src, f = st.off.frame, x = Math.min(m[4], -f.x), y = Math.min(m[5], -f.y);
    view = { x: x - MARGIN, y: y - MARGIN, w: Math.max(m[4] + src.W, s.w - f.x) - x + 2 * MARGIN, h: Math.max(m[5] + src.H, s.h - f.y) - y + 2 * MARGIN };
  } else view = { x: -MARGIN, y: -MARGIN, w: s.w + 2 * MARGIN, h: s.h + 2 * MARGIN };
  const k = Math.min(6, 1600 / view.h);
  view.k = k;
  c.width = Math.round(view.w * k); c.height = Math.round(view.h * k);
  g.fillStyle = "#E3E9DF"; g.fillRect(0, 0, c.width, c.height);
  const base = () => g.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
  const art = (side) => {
    g.transform(...matrix(side));
    const e = st.ext[side];
    if (e) {
      const i = hole(e);
      g.save(); g.beginPath(); g.rect(e.r.x, e.r.y, e.r.w, e.r.h); g.rect(i.x, i.y, i.w, i.h); g.clip("evenodd");
      g.drawImage(e.canvas, e.r.x, e.r.y, e.r.w, e.r.h);
      g.restore();
      // Den hvide kant i filen skal ikke dække det nye
      if (e.inner.trim) { g.beginPath(); g.rect(e.inner.x, e.inner.y, e.inner.w, e.inner.h); g.clip(); }
    }
    g.drawImage(st[side].src.canvas, 0, 0, st[side].src.W, st[side].src.H);
  };
  base();
  if (framed()) { g.save(); g.globalAlpha = 0.45; art("front"); g.restore(); }
  g.fillStyle = "#FFFFFF"; g.fillRect(0, -BLEED, s.w, s.h + 2 * BLEED);
  for (const side of SIDES) {
    if (st.bg[side]) { g.fillStyle = `rgb(${st.bg[side].rgb})`; g.fillRect(...area(side)); }
    if (st[side]) { g.save(); g.beginPath(); g.rect(...area(side)); g.clip(); art(side); g.restore(); continue; }
    g.fillStyle = "#B3401A"; g.font = "600 6px sans-serif"; g.textAlign = "center";
    g.fillText(side === "front" ? T("Vælg forsiden") : T("Vælg bagsiden"), s.w / 2, (side === "front" ? 0.75 : 0.25) * s.h, s.w - 10);
  }
  if ($("plet").checked) { g.fillStyle = "#000000"; g.fillRect(WHITE, -BLEED, 2, 10); }
  // Frøkodelinjen skal kunne læses på baggrunden
  const l = line();
  let warn = "";
  if (l.text) {
    const b = lineBox(l.text), X = Math.round((b.x - b.w / 2 - view.x) * k), Y = Math.round((b.y - b.h - view.y) * k);
    const d = g.getImageData(X, Y, Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(2 * b.h * k))).data;
    let light = 0;
    for (let i = 0; i < d.length; i += 4) light += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    if (light / (d.length / 4) < 120 && !white()) warn = T("Baggrunden er mørk her, så den sorte linje kan ikke læses. Vælg hvid, eller flyt den til et lyst sted.");
    else if (light / (d.length / 4) > 170 && white()) warn = T("Baggrunden er lys her, så den hvide linje kan ikke læses. Vælg sort, eller flyt den til et mørkt sted.");
    else if (b.x - b.w / 2 < 0.5 || b.x + b.w / 2 > s.w - 0.5 || b.y - b.h / 2 < 0.5 || b.y + b.h / 2 > s.h - 0.5) warn = T("Linjen ligger ved kanten og kan blive skåret af. Flyt den længere ind.");
    g.save(); g.translate(b.x, b.y); g.rotate((st.lineTurn * Math.PI) / 180);
    g.fillStyle = white() ? "#FFFFFF" : "#000000"; g.textAlign = "center"; g.font = `${pt() / MM}px Verdana, 'DejaVu Sans', sans-serif`; g.fillText(l.text, 0, b.h / 2);
    g.strokeStyle = "#1565C0"; g.lineWidth = 0.3; g.strokeRect(-b.w / 2 - 0.8, -b.h / 2 - 0.8, b.w + 1.6, b.h + 1.6);
    g.restore();
  }
  $("linjeadvarsel").textContent = l.wrong ? T("Skriv NL-nummeret med tal, og brug kun bogstaver, tal, punktum, skråstreg og bindestreg i Lot nr.") : warn || (l.text ? T("Linjen bliver: {0}", l.text) : T("Udfyld felterne, så kommer linjen med i filen."));
  const stroke = (colour, dash, w = 0.4) => { g.strokeStyle = colour; g.setLineDash(dash); g.lineWidth = w; };
  stroke("#1565C0", []); g.strokeRect(0, 0, s.w, s.h);
  stroke("#1565C0", [2, 1.5]); g.beginPath(); g.moveTo(0, s.h / 2); g.lineTo(s.w, s.h / 2); g.stroke();
  stroke("#E07A1F", [2, 1.5]); g.strokeRect(WHITE, -BLEED, s.w - 2 * WHITE, s.h + 2 * BLEED);
  stroke("#14251B", [], 0.5); g.beginPath();
  for (const [x, y, X, Y] of marks()) { g.moveTo(x, y); g.lineTo(X, Y); }
  g.stroke();
  g.setTransform(1, 0, 0, 1, 0, 0);
  controls(l);
}

function controls(l) {
  $("maal").value = st.size;
  const moves = { frame: st.joined, front: !st.joined && st.front, back: !st.joined && st.back, line: Boolean(l.text) };
  if (!moves[st.sel]) st.sel = Object.keys(moves).find((k) => moves[k]) || "front";
  for (const k in moves) { $(`flyt-${k}`).hidden = !moves[k]; $(`flyt-${k}`).setAttribute("aria-pressed", k === st.sel); }
  for (const side of SIDES) {
    const src = st[side]?.src, box = src?.box, s = size(), h = st.joined || st[side]?.whole ? s.h : s.h / 2;
    const fits = src && (near(box.w, s.w, 7) || near(box.w, s.print, 7)) && near(box.h, h, 7);
    $(`navn-${side}`).textContent = src ? `${src.name}: ${nf(box.w, 1)} x ${nf(box.h, 1)} mm. ${fits ? "" : T("Målet passer ikke til den valgte størrelse, så tjek placeringen.")}` : T("Mangler. Vælg filen her.");
    $(`drej-${side}`).disabled = !st[side];
    $(`drej-${side}`).setAttribute("aria-pressed", st[side]?.turn === 180);
  }
  for (const side of SIDES) {
    const b = st.bg[side];
    $(`pipette-${side}`).setAttribute("aria-pressed", st.pick === side);
    $(`proeve-${side}`).style.background = b ? `rgb(${b.rgb})` : "";
    $(`proeve-${side}`).hidden = $(`ingen-${side}`).hidden = !b;
    const v = b && (b.kind === "gray" ? [0, 0, 0, 1 - b.v[0]] : b.kind === "spot" ? [] : b.v);
    [..."cmyk"].forEach((k, i) => { const f = $(`${k}-${side}`); if (document.activeElement !== f) f.value = v?.length ? Math.round(v[i] * 100) : ""; });
    $(`farvenote-${side}`).textContent = st.pick === side ? T("Klik på farven i grafikken.") : st.said[side];
  }
  if ($("ai")) {
    for (const side of SIDES) $(`ai-${side}`).disabled = !st[side] || busy;
    $("ai-fortryd").hidden = !st.past.length || busy;
  }
  $("cmykfelt").hidden = !SIDES.some((k) => st[k]?.raw.rgb);
  $("ark").style.cursor = st.pick ? "crosshair" : "";
  $("byt").hidden = st.joined;
  $("traek").textContent = framed() ? T("Træk klippehjørnerne på plads på grafikken med mus eller finger, eller brug piletasterne.") : T("Træk grafikken på plads mellem klippehjørnerne med mus eller finger, eller brug piletasterne.");
  const o = st.off[st.sel];
  for (const [id, v] of [["dx", o.x], ["dy", o.y]]) if (document.activeElement !== $(id)) $(id).value = Number(v.toFixed(2));
  for (const k of ALIGN) $(`stil-${k}`).setAttribute("aria-pressed", st.align === k && !st.off.line.x);
  $("linjefelter").hidden = !l.need.nl && !l.need.lot;
  $("felt-nl").hidden = !l.need.nl; $("felt-lot").hidden = !l.need.lot;
  $("linjenote").textContent = !l.need.nl && !l.need.lot ? T("NL-nummer og Lot nr. står allerede i filen.") : T("Vi fandt ikke hele linjen i filen. Den sættes ind med Verdana. Er teksten lavet om til kurver, kan vi ikke læse den, så tjek selv, om den er der.");
}

// Flytter det valgte. Når hele arket er drejet på den ene side, følger grafikken stadig musen.
function shift(dx, dy) {
  const o = st.off[st.sel], sign = st.sel === "frame" && !framed() ? -1 : 1;
  o.x += sign * dx; o.y += sign * dy;
  show();
}

// Pipetten: farven under klikket bliver baggrund på den valgte side
async function pick([x, y]) {
  const side = st.pick, now = st, from = y > size().h / 2 ? "front" : "back", src = st[from]?.src;
  const say = (t) => { st.said[side] = t; show(); };
  if (!src) return;
  const m = matrix(from), det = m[0] * m[3] - m[1] * m[2], X = x - m[4], Y = y - m[5];
  const px = Math.floor(((X * m[3] - Y * m[2]) / det) * src.px), py = Math.floor(((Y * m[0] - X * m[1]) / det) * src.px);
  const g = src.canvas.getContext("2d"), at = g.getImageData(px, py, 1, 1).data;
  if (at[3] < 250) { $(`farvenote-${side}`).textContent = T("Der er ingen farve her. Klik et andet sted på grafikken."); return; }
  st.pick = null;
  say(T("Finder farven …"));
  const { pdflib: L } = src, rgb = [...at.slice(0, 3)];
  try {
    src.seen ||= src.fills.length ? await look(L, src.fills) : [];
    let hit = -1, low = 4;
    src.seen.forEach((s, i) => { const d = Math.max(...s.map((v, j) => Math.abs(v - rgb[j]))); if (d < low) { low = d; hit = i; } });
    let bg, note;
    if (hit >= 0) {
      bg = { ...src.fills[hit], rgb: src.seen[hit] };
      if (bg.kind === "rgb") {
        const v = await oneColour(L, bg);
        bg = { v, rgb: (await look(L, [{ v }]))[0] };
      }
      note = src.fills[hit].kind === "rgb" ? T("Farven er RGB i jeres fil og er omregnet til CMYK. Ret tallene, hvis I kender de rigtige.") : bg.kind === "spot" ? T("Farven er {0} fra jeres fil.", bg.name) : T("Farven er hentet direkte fra jeres fil.");
    } else {
      // Et lille udsnit, så støj i et billede ikke bestemmer farven
      const d = g.getImageData(px - 2, py - 2, 5, 5).data, sum = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) { n++; for (const j of [0, 1, 2]) sum[j] += d[i + j]; }
      const v = src.rgb ? await screenColour(sum.map((s) => s / n)) : await toCmyk(L, sum.map((s) => s / n));
      bg = { v, rgb: (await look(L, [{ v }]))[0] };
      note = T("Farven er omregnet til CMYK, fordi den ligger i et billede, et forløb eller er RGB. Ret tallene, hvis I kender de rigtige.");
    }
    if (st !== now) return;
    st.bg[side] = bg;
    say(note);
  } catch (e) { console.error(e); if (st === now) say(T("Farven kunne ikke læses. Skriv CMYK-tallene i felterne.")); }
}
const repair = (side, e) => finish(without(st[side].src, e.mark, e.step), e);
// AI-prøven (kun admin). Området findes på grafikken, så billedet følger med, når siden flyttes eller drejes.
let busy = false;
async function extendSide(side) {
  const now = st, a = st[side], say = (t) => { $("ainote").textContent = t; };
  const wide = $("ai-bred").checked, m = matrix(side), [ax, ay, aw, ah] = area(side, wide), s = m[0];
  const box = { x: (s > 0 ? ax - m[4] : m[4] - ax - aw), y: (s > 0 ? ay - m[5] : m[5] - ay - ah), w: aw, h: ah };
  // Den sorte markering ligger øverst til venstre på arket, altså på bagsiden
  const mark = side === "back" ? { x: s > 0 ? 3.8 - m[4] : m[4] - 6.2, y: s > 0 ? -BLEED - 0.4 - m[5] : m[5] - 7.2, w: 2.4, h: BLEED + 7.6 } : null, step = s * 2.6;
  const inner = filled(a.src, box, mark), cut = inner && { trim: inner.trim, x: Math.max(inner.x, box.x), y: Math.max(inner.y, box.y) };
  if (cut) { cut.w = Math.min(inner.x + inner.w, box.x + box.w) - cut.x; cut.h = Math.min(inner.y + inner.h, box.y + box.h) - cut.y; }
  if (!cut || cut.w < 10 || cut.h < 10) return say(T("Der er for lidt grafik på siden til at forlænge den."));
  if (cut.w > box.w - 0.1 && cut.h > box.h - 0.1) return say(T("Grafikken når allerede helt ud til trykkanten."));
  busy = true;
  say(T("AI tegner kanten. Det tager normalt under et minut …"));
  show();
  try {
    const e = await ask(without(a.src, mark, step), box, cut);
    if (st !== now || st[side] !== a) return;
    st.past.push({ side, ext: st.ext[side], plet: mark && !$("plet").checked });
    st.ext[side] = repair(side, Object.assign(e, { wide, mark, step }));
    if (mark) $("plet").checked = true;
    say(T("Kanten er tegnet. Se den igennem, før filen sendes til tryk. Gratis billeder tilbage i dag: {0}.", e.left) + (wide ? ` ${T("Der skal være 4 mm hvid kant i hver side. Ved oplag under 10.000 stk. kan vi nogle gange trykke helt ud til kanten. Spørg os først, om det kan godkendes: info@promoseeds.flowers.")}` : ""));
  } catch (e) { console.error(e); say(e.known ? e.message : T("AI kunne ikke lave billedet lige nu. Prøv igen om lidt.")); } finally { busy = false; if (st) show(); }
}
// CMYK skrevet direkte i felterne
let typed = 0;
async function write(side) {
  const mine = ++typed, now = st, L = (st.front || st.back).src.pdflib;
  const v = [..."cmyk"].map((k) => Math.min(100, Math.max(0, $(`${k}-${side}`).valueAsNumber || 0)) / 100);
  const [rgb] = await look(L, [{ v }]);
  if (mine !== typed || st !== now) return;
  st.bg[side] = { v, rgb };
  st.said[side] = "";
  show();
}

const FONT = "/js/pdf/DejaVuSans-latin.ttf";
// Verdana må ikke ligge på hjemmesiden. Chrome og Edge kan hente den fra brugerens egen computer.
async function verdana() {
  try {
    const [f] = await window.queryLocalFonts({ postscriptNames: ["Verdana"] });
    if (f) return { bytes: await (await f.blob()).arrayBuffer(), real: true };
  } catch (e) { console.info("Verdana:", e?.name); }
  return { bytes: await (await fetch(FONT)).arrayBuffer(), real: false };
}

async function build(font, text) {
  const { pdflib: L } = st.front.src, { PDFDocument, PDFName, PDFArray, PDFDict, PDFRawStream, PDFStream, PDFObjectCopier, decodePDFRawStream } = L;
  const out = await PDFDocument.create(), ctx = out.context, s = size(), n = (v) => Number(v.toFixed(5));
  const W = s.w + 2 * MARGIN, H = s.h + 2 * MARGIN, page = out.addPage([W * MM, H * MM]);
  // Fra mm på arket til punkter i PDF'en
  const P = [MM, 0, 0, -MM, MARGIN * MM, (MARGIN + s.h) * MM];
  const forms = new Map(), copiers = new Map(), layers = [], seen = new Map(), res = { XObject: {}, ColorSpace: {}, ExtGState: { O: { Type: "ExtGState", OP: true, op: true, OPM: 1 }, K: { Type: "ExtGState", OP: false, op: false, OPM: 0 } } };
  let body = "";
  const rect = ([x, y, w, h]) => `${n(P[4] + x * MM)} ${n(P[5] - (y + h) * MM)} ${n(w * MM)} ${n(h * MM)} re`;
  for (const side of SIDES) {
    const { src } = st[side];
    if (!forms.has(src)) {
      if (!copiers.has(src.doc)) {
        const copier = PDFObjectCopier.for(src.doc.context, ctx), root = src.doc.catalog;
        copiers.set(src.doc, copier);
        // Slukkede lag skal blive ved med at være slukkede
        const oc = root.lookup(PDFName.of("OCProperties"));
        if (oc instanceof PDFDict) layers.push(copier.copy(oc));
        const intent = root.lookup(PDFName.of("OutputIntents"));
        if (intent && !out.catalog.has(PDFName.of("OutputIntents"))) out.catalog.set(PDFName.of("OutputIntents"), copier.copy(intent));
      }
      const copier = copiers.get(src.doc), node = src.page.node, contents = node.Contents(), look = (o) => src.doc.context.lookup(o);
      const parts = (contents instanceof PDFArray ? contents.asArray().map(look) : [contents]).filter((x) => x instanceof PDFStream).map((x) => (x instanceof PDFRawStream ? decodePDFRawStream(x).decode() : x.getUnencodedContents()));
      const all = new Uint8Array(parts.reduce((sum, x) => sum + x.length + 1, 0));
      let at = 0;
      for (const x of parts) { all.set(x, at); at += x.length; all[at++] = 10; }
      const [x0, y0, x1, y1] = src.view, group = node.lookup(PDFName.of("Group"));
      if (group && !page.node.has(PDFName.of("Group"))) page.node.set(PDFName.of("Group"), copier.copy(group));
      const own = node.Resources();
      const form = ctx.flateStream(all, { Type: "XObject", Subtype: "Form", BBox: [x0, y0, x1, y1], Resources: own ? copier.copy(own) : {} });
      const key = `S${forms.size + 1}`;
      forms.set(src, key);
      res.XObject[key] = ctx.register(form);
    }
    // Baggrunden ligger bag grafikken og går med ud i beskæringen
    if (st.bg[side]) body += `q ${ink(L, ctx, st.bg[side], res.ColorSpace, seen)} ${rect(area(side))} f Q\n`;
    const e = st.ext[side];
    if (e) {
      const d = await pixelsToCmyk(e.canvas, src.rgb ? null : await screenTable(L)), key = `E${side}`, box = (b) => `${n(b.x)} ${n(b.y)} ${n(b.w)} ${n(b.h)} re`;
      res.XObject[key] = ctx.register(PDFRawStream.of(ctx.obj({ Type: "XObject", Subtype: "Image", Width: e.w, Height: e.h, ColorSpace: "DeviceCMYK", BitsPerComponent: 8, Filter: "FlateDecode", DecodeParms: { Predictor: 2, Colors: 4, BitsPerComponent: 8, Columns: e.w }, Length: d.length }), d));
      // Området uden om originalen klippes ud, så der ikke ligger noget bag gennemsigtige steder i den
      body += `q ${rect(area(side))} W n ${chain(matrix(side), P).map(n).join(" ")} cm ${box(e.r)} ${box(hole(e))} W* n ${n(e.r.w)} 0 0 ${n(-e.r.h)} ${n(e.r.x)} ${n(e.r.y + e.r.h)} cm /${key} Do Q\n`;
    }
    // Har filen selv en hvid kant, vises kun grafikken inden for den
    const on = matrix(side), own = e?.inner.trim ? `${chain(on, P).map(n).join(" ")} cm ${n(e.inner.x)} ${n(e.inner.y)} ${n(e.inner.w)} ${n(e.inner.h)} re W n ${src.m.map(n).join(" ")}` : chain(src.m, on, P).map(n).join(" ");
    body += `q ${rect(area(side))} W n ${own} cm /${forms.get(src)} Do Q\n`;
  }
  if ($("plet").checked) body += `q 0 0 0 1 k ${rect([WHITE, -BLEED, 2, 10])} f Q\n`;
  if (text) {
    const { default: fontkit } = await import("/js/pdf/fontkit.min.mjs");
    out.registerFontkit(fontkit);
    const f = await out.embedFont(font.bytes, { subset: true }), w = f.widthOfTextAtSize(text, pt()) / MM, b = lineBox(text, w), hex = f.encodeText(text);
    const m = chain([1 / MM, 0, 0, -1 / MM, -w / 2, b.h / 2], turnBy(st.lineTurn), move(b.x, b.y), P);
    res.Font = { F1: f.ref };
    // Sort trykkes oven på baggrunden. Hvid skal slå hul i den, for med overprint forsvinder den i tryk.
    body += `q ${white() ? "/K gs 0 0 0 0 k" : "/O gs 0 0 0 1 k"} BT /F1 ${pt()} Tf ${m.map(n).join(" ")} Tm ${hex} Tj ET Q\n`;
  }
  // Klippehjørnerne trykkes på alle plader
  res.ColorSpace.R = ctx.obj(["Separation", "All", "DeviceCMYK", { FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [1, 1, 1, 1], N: 1 }]);
  body += `q /R CS 1 SCN 0.25 w\n${marks().map(([x, y, X, Y]) => `${n(P[4] + x * MM)} ${n(P[5] - y * MM)} m ${n(P[4] + X * MM)} ${n(P[5] - Y * MM)} l S`).join("\n")}\nQ\n`;
  page.node.set(PDFName.of("Resources"), ctx.obj(res));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(body)));
  const y = MARGIN * MM;
  page.setTrimBox(y, y, s.w * MM, s.h * MM);
  page.setBleedBox(y - BLEED * MM, y - BLEED * MM, (s.w + 2 * BLEED) * MM, (s.h + 2 * BLEED) * MM);
  if (layers.length) out.catalog.set(PDFName.of("OCProperties"), mergeLayers(L, ctx, layers));
  out.setProducer("Promo Seeds"); out.setCreator("Promo Seeds");
  return out.save();
}

function mergeLayers({ PDFName, PDFArray, PDFDict }, ctx, list) {
  if (list.length === 1) return list[0];
  const all = ctx.obj([]), off = ctx.obj([]), order = ctx.obj([]);
  const add = (to, from) => { if (from instanceof PDFArray) from.asArray().forEach((x) => to.push(x)); };
  for (const o of list) {
    const d = o.lookup(PDFName.of("D")), groups = o.lookup(PDFName.of("OCGs"));
    add(all, groups);
    if (!(d instanceof PDFDict)) continue;
    add(order, d.lookup(PDFName.of("Order")));
    // Er alt slukket som udgangspunkt, er det kun lagene i ON, der er tændt
    if (String(d.lookup(PDFName.of("BaseState"))) === "/OFF") {
      const on = d.lookup(PDFName.of("ON")), lit = on instanceof PDFArray ? on.asArray().map(String) : [];
      groups.asArray().filter((x) => !lit.includes(String(x))).forEach((x) => off.push(x));
    } else add(off, d.lookup(PDFName.of("OFF")));
  }
  return ctx.obj({ OCGs: all, D: { Order: order, OFF: off } });
}

let link = "";
async function make() {
  const say = (t) => { $("lavstatus").textContent = t; };
  if (!st.front || !st.back) return say(st.front ? T("Vælg også bagsiden.") : T("Vælg også forsiden."));
  const l = line();
  if (l.wrong) return say(T("Ret NL-nummer eller Lot nr. først."));
  $("lav").disabled = true;
  try {
    // Browseren spørger om lov til at bruge skrifter, så det skal ske lige efter klikket
    const font = l.text ? await verdana() : null;
    say(T("Laver trykfilen …"));
    const bytes = await build(font, l.text), name = `${st.front.src.name.replace(/\.[^.]+$/, "")}-${size().w}x${size().h / 2}.pdf`;
    const file = new File([bytes], name, { type: "application/pdf" });
    URL.revokeObjectURL(link);
    link = URL.createObjectURL(file);
    $("hent").href = link; $("hent").download = name;
    await start(file, true);
    say([T("Trykfilen er klar. Hent den øverst på siden."), font && (font.real ? T("Linjen er sat med Verdana fra jeres computer.") : T("Browseren gav ikke adgang til Verdana, så linjen er sat med DejaVu Sans, som ligner. Brug Chrome eller Edge på en computer, og sig ja til skrifter, hvis det skal være Verdana."))].filter(Boolean).join(" "));
    $("status").scrollIntoView({ block: "start", behavior: "smooth" });
  } catch (e) {
    console.error(e);
    say(e.known ? e.message : T("Filen kunne ikke laves. Prøv igen, eller skriv til os."));
  } finally { $("lav").disabled = false; }
}

async function replace(side, file) {
  if (!file) return;
  $("lavstatus").textContent = T("Åbner {0} …", file.name);
  try {
    const src = await source(file), g = guess(src);
    if (st.joined) {
      // Den anden side bliver ved med at bruge sin halvdel af den første fil
      const other = side === "front" ? "back" : "front";
      st.joined = false;
      st[other].whole = true;
    }
    if (!st.front && !st.back) st.size = g.size;
    put(side, src, g.whole && g.cost < 3);
    placeAll();
    st.sel = side;
    $("lavstatus").textContent = "";
    show();
    await convert();
  } catch (e) { console.error(e); $("lavstatus").textContent = e.known ? e.message : T("PDF'en kan ikke læses. Eksportér den igen, og prøv en gang til."); }
}

function listen() {
  ready = true;
  const c = $("ark"), at = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * view.w + view.x, ((e.clientY - r.top) / r.height) * view.h + view.y]; };
  let drag = null;
  c.addEventListener("pointerdown", (e) => {
    if (st.pick) { pick(at(e)); return; }
    const [x, y] = at(e), l = line(), b = l.text && lineBox(l.text);
    if (b && Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(y - b.y) < b.h / 2 + 2.5) st.sel = "line";
    else st.sel = st.joined ? "frame" : y > size().h / 2 ? "front" : "back";
    drag = [e.clientX, e.clientY];
    c.setPointerCapture(e.pointerId);
    show();
  });
  c.addEventListener("pointermove", (e) => {
    if (!drag || !st) return;
    const mm = view.w / c.getBoundingClientRect().width, [x, y] = drag;
    drag = [e.clientX, e.clientY];
    if (st[st.sel] !== null) shift((e.clientX - x) * mm, (e.clientY - y) * mm);
  });
  for (const t of ["pointerup", "pointercancel"]) c.addEventListener(t, () => { drag = null; });
  c.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 5 : 0.5, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) { e.preventDefault(); shift(...d); }
  });
  for (const k of ["frame", "front", "back", "line"]) $(`flyt-${k}`).addEventListener("click", () => { st.sel = k; show(); });
  for (const [id, k] of [["dx", "x"], ["dy", "y"]]) {
    $(id).addEventListener("input", () => { const v = $(id).valueAsNumber; if (Number.isFinite(v)) { st.off[st.sel][k] = Math.max(-400, Math.min(400, v)); show(); } });
    $(id).addEventListener("blur", show);
  }
  $("nulstil").addEventListener("click", () => { reset([st.sel]); show(); });
  $("maal").addEventListener("change", () => { st.size = Number($("maal").value); st.ext = { front: null, back: null }; st.past = []; placeAll(); show(); });
  for (const side of SIDES) {
    $(`drej-${side}`).addEventListener("click", () => { 
      st[side].turn = (st[side].turn + 180) % 360;
      // Filens egen sorte markering flytter med, når bagsiden drejes, så der skal en ny på pladsen
      if (side === "back" && st.joined) $("plet").checked = st.back.turn === 180 || !st.spotted;
      show();
    });
    $(`pipette-${side}`).addEventListener("click", () => { st.pick = st.pick === side ? null : side; show(); if (st.pick) $("ark").scrollIntoView({ block: "nearest", behavior: "smooth" }); });
    $(`ingen-${side}`).addEventListener("click", () => { typed++; st.bg[side] = null; st.said[side] = ""; show(); });
    for (const k of "cmyk") $(`${k}-${side}`).addEventListener("input", () => write(side));
    $(`fil-${side}`).addEventListener("change", (e) => { replace(side, e.target.files[0]); e.target.value = ""; });
  }
  $("byt").addEventListener("click", () => {
    const { front, back, ext, past } = st;
    put("front", back?.raw, back?.whole); put("back", front?.raw, front?.whole);
    convert();
    st.bg = { front: st.bg.back, back: st.bg.front };
    st.said = { front: st.said.back, back: st.said.front };
    st.ext = { front: ext.back, back: ext.front };
    st.past = past.map((p) => ({ side: p.side === "front" ? "back" : "front", ext: p.ext, plet: p.plet }));
    placeAll(); show();
  });
  for (const k of ALIGN) $(`stil-${k}`).addEventListener("click", () => { st.align = k; st.off.line.x = 0; if (line().text) st.sel = "line"; show(); });
  $("drej-line").addEventListener("click", () => { st.lineTurn = (st.lineTurn + 180) % 360; show(); });
  for (const id of ["nl", "lot", "punkt"]) $(id).addEventListener("input", show);
  $("punkt").addEventListener("change", () => { $("punkt").value = pt(); show(); });
  $("cmyk").addEventListener("change", convert);
  for (const id of ["hvid", "plet", "farve"]) $(id).addEventListener("change", show);
  if ($("ai")) {
    for (const side of SIDES) $(`ai-${side}`).addEventListener("click", () => extendSide(side));
    $("ai-fortryd").addEventListener("click", () => {
      const { side, ext, plet } = st.past.pop();
      st.ext[side] = ext && repair(side, ext);
      if (plet) $("plet").checked = false;
      $("ainote").textContent = side === "front" ? T("Fortrudt. Forsiden er, som den var før.") : T("Fortrudt. Bagsiden er, som den var før.");
      show();
    });
  }
  $("lav").addEventListener("click", make);
}

// files: én fil, eller forside og bagside. tested: resultatet af testen, når der er én fil.
export async function open(files, tested) {
  const next = { size: 0, joined: false, front: null, back: null, off: {}, sel: "frame", lineTurn: 180, align: "right", bg: { front: null, back: null }, said: { front: "", back: "" }, pick: null, ext: { front: null, back: null }, past: [], spotted: Boolean(tested?.spotted) };
  let why, a, b;
  if (files.length > 1) {
    const back = (f) => /bag|back|bak|tausta|rück|achter/i.test(f.name), order = back(files[0]) && !back(files[1]) ? [files[1], files[0]] : files;
    [a, b] = [await source(order[0]), await source(order[1])];
    why = T("Her er forside og bagside sat sammen på ét ark. Tjek, at de ligger rigtigt. I kan dreje dem 180 grader hver for sig.");
  } else {
    const opened = await load(files[0]);
    a = await source(files[0], 0, opened);
    if (opened.doc.getPageCount() > 1) {
      b = await source(files[0], 1, opened);
      why = T("Filen har flere sider. Side 1 er sat ind som forside og side 2 som bagside på ét ark.");
    }
  }
  const g = guess(a);
  st = next;
  st.size = g.size;
  reset();
  if (b) { put("front", a, g.whole && g.cost < 3); const h = guess(b); put("back", b, h.whole && h.cost < 3); }
  else if (g.whole || !(g.cost < 3)) {
    st.joined = true;
    put("front", a); put("back", a);
    why = tested?.marked ? (tested.rgb && tested.seed ? T("Filen bruger RGB. Under Farver kan I få den omregnet til CMYK.") : tested.seed ? T("Her kan I flytte klippehjørnerne, dreje siderne og lave filen igen.") : T("Vi fandt ikke NL-nummer og Lot nr. i filen. Dem kan I sætte ind her."))
      : T("Filen har ingen klippehjørner. Sæt dem på her: Vælg størrelsen, og træk dem på plads på grafikken.");
  } else {
    const back = /bag|back|bak|tausta|rück|achter/i.test(a.name);
    put(back ? "back" : "front", a);
    why = T("Filen har kun den ene side af posen. Vælg også filen med den anden side, så sætter vi dem sammen på ét ark.");
  }
  SIDES.forEach(place);
  $("hvid").checked = !tested?.marked;
  $("plet").checked = !tested?.spotted;
  $("lot").value = "";
  $("farve").value = "sort";
  $("cmyk").checked = false;
  $("cmyknote").textContent = "";
  $("lav").disabled = false;
  $("punkt").value = 3;
  $("hvorfor").textContent = why;
  $("lavstatus").textContent = "";
  if (!ready) listen();
  $("klar").hidden = false;
  show();
}
