// Mål, skrifter og faste ting på posens to sider. Hver side er oprejst, og målene er i mm fra dens øverste venstre hjørne.
// Toppen er folden. I bunden går trykket 3 mm ud over kanten.
import { SHEETS } from "./grafiktest.js";

export const BLEED = 3, WHITE = 4, LINE_PT = 6;
const PT = 25.4 / 72;
// bold: findes den fede udgave?
export const FONTS = { bricolage: ["Bricolage Grotesque", 1], instrument: ["Instrument Sans", 1], lato: ["Lato", 1], poppins: ["Poppins", 1], lora: ["Lora", 1], playfair: ["Playfair Display", 1], abril: ["Abril Fatface", 0], bebas: ["Bebas Neue", 0], caveat: ["Caveat", 1], dancing: ["Dancing Script", 1], pacifico: ["Pacifico", 0], amatic: ["Amatic SC", 1] };

export const panel = (data) => ({ w: SHEETS[data.size].w, h: SHEETS[data.size].h / 2 });
// Ved højst så mange poser må trykket gå ud i de 4 mm i hver side
export const TO_EDGE = 10000;
const field = (data, full) => { const { w, h } = panel(data), x = full && data.qty <= TO_EDGE ? -BLEED : WHITE; return [x, 0, w - 2 * x, h + BLEED]; };
// Her må fotos, grafik og tekst være. inset: brugeren vil selv holde de 4 mm fri.
export const area = (data) => field(data, !data.inset);
export const ground = (data) => field(data, data.edge);
// Den sorte markering er på 2 x 10 mm og ligger øverst til venstre på arket, altså nederst til højre på bagsiden
export const backMark = (data) => { const { w, h } = panel(data); return [w - WHITE - 2, h + BLEED - 10, 2, 10]; };
export const lineText = (id) => `NL-364334274 - Promoseeds - Lot nr. ${id}`;
// Frølinjens bredde, midte og grundlinje. Er der ikke plads ved siden af den sorte markering, rykker linjen op over den.
export async function lineAt(data, id) {
  const { w, h } = panel(data), f = await font("frølinje"), wide = (f.layout(lineText(id)).positions.reduce((a, q) => a + q.xAdvance, 0) / f.unitsPerEm) * LINE_PT * PT;
  return wide <= w - 2 * WHITE - 3 ? { w: wide, x: (w - 3) / 2, y: h - 1.8 } : { w: wide, x: w / 2, y: h + BLEED - 10 - 1 };
}

const fonts = new Map();
export function font(f, bold) {
  const line = f === "frølinje", key = line ? f : `${f}-${bold && FONTS[f][1] ? 700 : 400}`;
  if (!fonts.has(key)) {
    const p = Promise.all([import("/js/pdf/fontkit.min.mjs"), fetch(line ? "/js/pdf/DejaVuSans-latin.ttf" : `/js/skrifter/${key}.ttf`).then((r) => { if (!r.ok) throw new Error(key); return r.arrayBuffer(); })]).then(([k, b]) => k.default.create(new Uint8Array(b)));
    p.catch(() => fonts.delete(key));
    fonts.set(key, p);
  }
  return fonts.get(key);
}

// Teksten som kurver omkring sit midtpunkt. Den samme form bruges på skærmen og i trykfilen.
const shapes = new Map();
export function layout(o) {
  const key = JSON.stringify([o.s, o.f, o.b, o.p, o.al]);
  if (!shapes.has(key)) {
    if (shapes.size > 200) shapes.clear();
    const p = shape(o);
    p.catch(() => shapes.delete(key));
    shapes.set(key, p);
  }
  return shapes.get(key);
}
async function shape(o) {
  const f = await font(o.f, o.b), k = (o.p * PT) / f.unitsPerEm, high = o.p * PT * 1.2, missing = new Set();
  const lines = o.s.split("\n").map((line) => {
    for (const c of line) if (!f.hasGlyphForCodePoint(c.codePointAt(0))) missing.add(c);
    const run = line ? f.layout([...line].filter((c) => f.hasGlyphForCodePoint(c.codePointAt(0))).join("")) : { glyphs: [], positions: [] };
    return { run, w: run.positions.reduce((a, q) => a + q.xAdvance, 0) * k };
  });
  const w = Math.max(...lines.map((l) => l.w), 2), h = lines.length * high, ops = [], path = new Path2D();
  const up = f.ascent * k, down = -f.descent * k;
  lines.forEach(({ run, w: lw }, i) => {
    let x = { left: -w / 2, center: -lw / 2, right: w / 2 - lw }[o.al];
    const y = -h / 2 + i * high + (high - up - down) / 2 + up;
    run.glyphs.forEach((g, j) => {
      const q = run.positions[j], X = (v) => x + (q.xOffset + v) * k, Y = (v) => y - (q.yOffset + v) * k;
      let px = 0, py = 0;
      for (const { command, args: a } of g.path.commands) {
        if (command === "closePath") { ops.push(["h"]); path.closePath(); continue; }
        const v = a.map((n, m) => (m % 2 ? Y(n) : X(n)));
        if (command === "moveTo") { ops.push(["m", ...v]); path.moveTo(...v); }
        else if (command === "lineTo") { ops.push(["l", ...v]); path.lineTo(...v); }
        else {
          const c = command === "bezierCurveTo" ? v : [px + (2 / 3) * (v[0] - px), py + (2 / 3) * (v[1] - py), v[2] + (2 / 3) * (v[0] - v[2]), v[3] + (2 / 3) * (v[1] - v[3]), v[2], v[3]];
          ops.push(["c", ...c]); path.bezierCurveTo(...c);
        }
        [px, py] = v.slice(-2);
      }
      x += q.xAdvance * k;
    });
  });
  return { w, h, ops, path, missing: [...missing] };
}
