// Test din grafik: kontrollerer en trykfil i browseren. Filen sendes ikke til serveren.
// grafikark.js samler forside og bagside, sætter klippehjørner på og laver den færdige PDF.
import { open } from "./grafikark.js";

export const MM = 72 / 25.4;
const MIN_DPI = 210;
// Ark: bredde, højde, trykbredde, og skabelonens side (bredde, højde, arkets venstre og øverste kant)
export const SHEETS = [
  { name: "62,09 x 79 mm", w: 62.09, h: 158, print: 54.09, page: [200, 220, 63.02, 23.96] },
  { name: "87,09 x 127 mm", w: 87.09, h: 254, print: 79.09, page: [210, 297, 63.63, 16.75] },
  { name: "101,6 x 152,5 mm", w: 101.6, h: 305, print: 93.6, page: [250, 360, 79.08, 22.8] },
];
const DIE = /stans|cut ?contour|\bdie\b|dieline|kiss ?cut|^template$|werktekening/i;
const GUIDES = /mm white trim|maximum width|max\.?\s*width|mm bleed|Delete layer STANS/i;
export const $ = (id) => document.getElementById(id);
const english = document.documentElement.lang === "en";
// Tal i teksterne er skrevet på dansk. På engelsk bliver 10.000 til 10,000 og 62,09 til 62.09
export const num = (s) => (english ? s.replace(/\d[\d.,]*\d/g, (n) => n.replace(/\.(?=\d{3}(?!\d))/g, "_").replace(/,/g, ".").replace(/_/g, ",")) : s);
export const nf = (n, d = 2) => Number(n.toFixed(d)).toLocaleString(english ? "en-GB" : "da-DK");
// Tekster står på dansk i T(…). På de andre sprog kommer oversættelserne med i siden.
const words = JSON.parse($("ordbog")?.textContent || "{}");
export const T = (text, ...values) => num(words[text] || text).replace(/\{(\d)\}/g, (_, i) => values[i]);
const SIZES = num("62,09 x 158 mm, 87,09 x 254 mm, 101,6 x 305 mm");

export const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];

// Deler en PDF-indholdsstrøm op i operander og operatorer
export function* tokens(b) {
  const ws = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const delim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  let i = 0;
  while (i < b.length) {
    const c = b[i], at = i;
    if (ws(c)) { i++; continue; }
    if (c === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; continue; }
    if (c === 40) {
      let depth = 1; const start = i++;
      while (i < b.length && depth) { if (b[i] === 92) i++; else if (b[i] === 40) depth++; else if (b[i] === 41) depth--; i++; }
      yield { t: "str", v: i - start - 2, s: at, e: i }; continue;
    }
    if (c === 60 && b[i + 1] !== 60) { const s = i; while (i < b.length && b[i] !== 62) i++; i++; yield { t: "str", v: i - s - 2, s: at, e: i }; continue; }
    if (c === 60 || c === 62) { i += 2; yield { t: "p", s: at, e: i }; continue; }
    if (c === 91 || c === 93 || c === 123 || c === 125 || c === 41) { i++; yield { t: "p", s: at, e: i }; continue; }
    let j = i + 1;
    while (j < b.length && !ws(b[j]) && !delim(b[j])) j++;
    const s = String.fromCharCode.apply(null, b.subarray(i, j));
    i = j;
    if (c === 47) yield { t: "name", v: s.slice(1).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), s: at, e: i };
    else if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(s)) yield { t: "num", v: parseFloat(s), s: at, e: i };
    else {
      yield { t: "op", v: s, s: at, e: i };
      if (s === "ID") {
        // Billeddata direkte i strømmen: spring frem til EI
        i++;
        while (i < b.length && !(b[i] === 69 && b[i + 1] === 73 && ws(b[i - 1]) && (i + 2 >= b.length || ws(b[i + 2])))) i++;
      }
    }
  }
}

export async function inspect(L, doc, page) {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFRawStream, PDFStream, PDFString, PDFHexString, decodePDFRawStream } = L;
  const ctx = doc.context;
  const look = (o) => ctx.lookup(o);
  const get = (d, k) => (d instanceof PDFDict ? look(d.get(PDFName.of(k))) : undefined);
  const name = (o) => (o instanceof PDFName ? o.decodeText() : undefined);
  const num = (o) => (o instanceof PDFNumber ? o.asNumber() : undefined);
  const found = { images: [], lines: [], colours: new Map(), spots: new Set(), fonts: new Map(), fills: new Map(), rich: 0, noOverprint: 0, blackText: 0, unread: 0 };
  const uses = (kind) => found.colours.set(kind, (found.colours.get(kind) || 0) + 1);

  // Farverum som { kind: "cmyk" | "gray" | "rgb" | "lab" | "spot" | "pattern" | "ukendt", names }
  function space(o, res, depth = 0) {
    o = look(o);
    if (depth > 8 || !o) return { kind: "ukendt" };
    if (o instanceof PDFName) {
      const n = name(o);
      if (/^(DeviceCMYK|CMYK)$/.test(n)) return { kind: "cmyk" };
      if (/^(DeviceGray|G|CalGray)$/.test(n)) return { kind: "gray" };
      if (/^(DeviceRGB|RGB|CalRGB)$/.test(n)) return { kind: "rgb" };
      if (n === "Pattern") return { kind: "pattern" };
      const own = get(get(res, "ColorSpace"), n);
      return own ? space(own, res, depth + 1) : { kind: "ukendt" };
    }
    if (!(o instanceof PDFArray)) return { kind: "ukendt" };
    const n = name(look(o.get(0)));
    if (n === "ICCBased") {
      const s = look(o.get(1)), c = num(look(s?.dict?.get(PDFName.of("N"))));
      return { kind: { 1: "gray", 3: "rgb", 4: "cmyk" }[c] || "ukendt" };
    }
    if (n === "CalRGB") return { kind: "rgb" };
    if (n === "CalGray") return { kind: "gray" };
    if (n === "Lab") return { kind: "lab" };
    if (n === "Indexed" || n === "I") return space(o.get(1), res, depth + 1);
    if (n === "Pattern") return { kind: "pattern" };
    if (n === "Separation") return { kind: "spot", names: [name(look(o.get(1)))] };
    if (n === "DeviceN") return { kind: "spot", names: look(o.get(1)).asArray().map((x) => name(look(x))) };
    return space(look(o.get(0)), res, depth + 1);
  }
  const PROCESS = /^(Cyan|Magenta|Yellow|Black|All|None)$/;
  const paint = (c) => {
    if (c.kind === "spot") c.names.forEach((n) => (PROCESS.test(n) ? uses("cmyk") : found.spots.add(n)));
    else if (c.kind !== "pattern") uses(c.kind);
  };
  const shading = (o, res) => {
    o = look(o);
    const d = o instanceof PDFDict ? o : o?.dict;
    if (d) paint(space(d.get(PDFName.of("ColorSpace")), res));
  };
  function font(f) {
    if (!(f instanceof PDFDict)) return;
    const base = name(get(f, "BaseFont")) || "ukendt";
    const type = name(get(f, "Subtype"));
    if (type === "Type3") return;
    const inner = type === "Type0" ? look(get(f, "DescendantFonts")?.get(0)) : f;
    const d = get(inner, "FontDescriptor");
    found.fonts.set(base.replace(/^[A-Z]{6}\+/, ""), Boolean(get(d, "FontFile") || get(d, "FontFile2") || get(d, "FontFile3")));
  }
  const bytesOf = (s) => {
    try { return s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents?.() || new Uint8Array(); } catch { found.unread++; return new Uint8Array(); }
  };
  const image = (w, h, m, cs, mask) => {
    const wmm = Math.hypot(m[0], m[1]) / MM, hmm = Math.hypot(m[2], m[3]) / MM;
    if (cs) paint(cs);
    if (!w || !h || wmm < 0.1 || hmm < 0.1) return;
    const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
    found.images.push({ dpi: Math.min(w / (wmm / 25.4), h / (hmm / 25.4)), wmm, hmm, mask, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  };

  function run(bytes, res, start, depth) {
    let g = { m: start, fill: { kind: "gray" }, stroke: { kind: "gray" }, fv: [0], op: false, tr: 0 };
    const stack = [];
    let args = [], inline = null, path = [], at = null;
    // Rette linjer gemmes, så klippehjørnerne kan findes
    const point = (x, y) => [x * g.m[0] + y * g.m[2] + g.m[4], x * g.m[1] + y * g.m[3] + g.m[5]];
    const keep = () => { found.lines.push(...path); path = []; };
    const nums = () => args.filter((a) => a.t === "num").map((a) => a.v);
    const last = () => args.filter((a) => a.t === "name").at(-1)?.v;
    const pattern = (c) => {
      if (c.kind !== "pattern" || !c.pat) return paint(c);
      const p = get(get(res, "Pattern"), c.pat);
      const d = p instanceof PDFDict ? p : p?.dict;
      if (!d) return;
      if (num(get(d, "PatternType")) === 2) shading(d.get(PDFName.of("Shading")), res);
      else if (depth < 12) run(bytesOf(p), get(d, "Resources") || res, start, depth + 1);
    };
    // Rene farver gemmes med deres eget farverum, så pipetten kan genbruge dem uden omregning
    const fill = () => {
      const { kind, raw, names } = g.fill;
      if (/^(cmyk|gray|spot|rgb)$/.test(kind) && found.fills.size < 400 && g.fv.length) found.fills.set(`${kind} ${raw || ""} ${g.fv}`, { kind, cs: raw, v: g.fv, name: names?.join(" + ") });
      pattern(g.fill);
    };
    const stroke = () => pattern(g.stroke);
    const show = () => {
      if (g.tr === 3 || g.tr === 7) return;
      if (g.tr !== 1) fill();
      if (g.tr === 1 || g.tr === 2) stroke();
      if (g.tr === 1) return;
      const v = g.fv;
      if (g.fill.kind === "cmyk" && v.length === 4) {
        if (v[3] >= 0.85 && v[0] + v[1] + v[2] > 0.02) found.rich++;
        else if (v[3] >= 0.99) { found.blackText++; if (!g.op) found.noOverprint++; }
      } else if (g.fill.kind === "gray" && v[0] <= 0.01) { found.blackText++; if (!g.op) found.noOverprint++; }
    };
    for (const k of tokens(bytes)) {
      if (k.t !== "op") { args.push(k); continue; }
      const n = nums();
      switch (k.v) {
        case "q": stack.push({ ...g }); break;
        case "Q": g = stack.pop() || g; break;
        case "cm": if (n.length >= 6) g.m = mul(n, g.m); break;
        case "g": g.fill = { kind: "gray" }; g.fv = n; break;
        case "G": g.stroke = { kind: "gray" }; break;
        case "rg": g.fill = { kind: "rgb" }; g.fv = n; break;
        case "RG": g.stroke = { kind: "rgb" }; break;
        case "k": g.fill = { kind: "cmyk" }; g.fv = n; break;
        case "K": g.stroke = { kind: "cmyk" }; break;
        case "cs": g.fill = space(PDFName.of(last() || ""), res); g.fill.raw = get(res, "ColorSpace")?.get(PDFName.of(last() || "")); g.fv = g.fill.kind === "cmyk" ? [0, 0, 0, 1] : g.fill.kind === "spot" ? g.fill.names.map(() => 1) : [0]; break;
        case "CS": g.stroke = space(PDFName.of(last() || ""), res); break;
        case "sc": case "scn": g.fv = n; if (last()) g.fill = { ...g.fill, kind: "pattern", pat: last() }; break;
        case "SCN": if (last()) g.stroke = { ...g.stroke, kind: "pattern", pat: last() }; break;
        case "gs": {
          const s = get(get(res, "ExtGState"), last());
          const op = get(s, "op") ?? get(s, "OP");
          if (op !== undefined) g.op = String(op) === "true";
          break;
        }
        case "m": at = point(n[0], n[1]); break;
        case "l": { const to = point(n[0], n[1]); if (at) path.push([...at, ...to]); at = to; break; }
        case "c": at = point(n[4], n[5]); break;
        case "v": case "y": at = point(n[2], n[3]); break;
        case "re": {
          // Et meget smalt rektangel er også en streg
          const [x, y] = point(n[0], n[1]), [X, Y] = point(n[0] + n[2], n[1] + n[3]);
          if (Math.abs(X - x) < 1.5) path.push([(x + X) / 2, y, (x + X) / 2, Y]);
          else if (Math.abs(Y - y) < 1.5) path.push([x, (y + Y) / 2, X, (y + Y) / 2]);
          break;
        }
        case "n": path = []; break;
        case "f": case "F": case "f*": fill(); keep(); break;
        case "S": case "s": stroke(); keep(); break;
        case "B": case "B*": case "b": case "b*": fill(); stroke(); keep(); break;
        case "sh": shading(get(get(res, "Shading"), last()), res); break;
        case "Tr": g.tr = n[0] || 0; break;
        case "Tf": font(get(get(res, "Font"), last())); break;
        case "Tj": case "TJ": case "'": case '"': show(); break;
        case "ID": {
          inline = {};
          args.forEach((a, i) => { if (a.t === "name" && args[i + 1]) inline[a.v] = args[i + 1]; });
          const cs = inline.CS || inline.ColorSpace, mask = args.some((a, i) => a.t === "name" && /^(IM|ImageMask)$/.test(a.v));
          if (mask) fill();
          image((inline.W || inline.Width)?.v, (inline.H || inline.Height)?.v, g.m, cs?.t === "name" ? space(PDFName.of(cs.v), res) : null, mask);
          break;
        }
        case "Do": {
          const x = get(get(res, "XObject"), last());
          if (!(x instanceof PDFStream)) break;
          const type = name(get(x.dict, "Subtype"));
          if (type === "Form" && depth < 12) {
            const m = get(x.dict, "Matrix"), fm = m instanceof PDFArray ? m.asArray().map((v) => num(look(v))) : [1, 0, 0, 1, 0, 0];
            run(bytesOf(x), get(x.dict, "Resources") || res, mul(fm, g.m), depth + 1);
          } else if (type === "Image") {
            const mask = String(get(x.dict, "ImageMask")) === "true";
            if (mask) fill();
            const cs = x.dict.get(PDFName.of("ColorSpace"));
            image(num(get(x.dict, "Width")), num(get(x.dict, "Height")), g.m, mask ? null : cs ? space(cs, res) : { kind: "ukendt" }, mask);
          }
          break;
        }
      }
      args = [];
    }
  }
  const content = page.node.Contents();
  const parts = content instanceof PDFArray ? content.asArray().map(look) : content ? [content] : [];
  const chunks = parts.map(bytesOf);
  const all = new Uint8Array(chunks.reduce((s, c) => s + c.length + 1, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; all[at++] = 10; }
  run(all, page.node.Resources(), [1, 0, 0, 1, 0, 0], 0);

  const ocgs = get(get(doc.catalog, "OCProperties"), "OCGs");
  found.layers = ocgs instanceof PDFArray ? ocgs.asArray().map((r) => { const n = get(look(r), "Name"); return n instanceof PDFString || n instanceof PDFHexString ? n.decodeText() : ""; }) : [];
  return found;
}

// Klippehjørnerne er korte streger uden for arket. Lodrette streger giver arkets sider, vandrette giver top og bund.
export function cropMarks(lines) {
  const short = (v) => v > 1 * MM && v < 20 * MM, V = [], H = [];
  for (const [x, y, X, Y] of lines) {
    if (Math.abs(x - X) < 0.2 && short(Math.abs(y - Y))) V.push({ at: (x + X) / 2, from: Math.min(y, Y), to: Math.max(y, Y) });
    if (Math.abs(y - Y) < 0.2 && short(Math.abs(x - X))) H.push({ at: (y + Y) / 2, from: Math.min(x, X), to: Math.max(x, X) });
  }
  const pairs = (list, size) => {
    const at = [...new Set(list.map((l) => Math.round(l.at * 10) / 10))], out = [];
    for (const a of at) for (const b of at) if (b > a && (size ? Math.abs((b - a) / MM - size) <= 0.7 : b - a > 40 * MM)) out.push([a, b]);
    return out.sort((a, b) => b[1] - b[0] - a[1] + a[0]);
  };
  const near = (a, b) => Math.abs(a - b) < 0.2, slack = 0.5 * MM;
  // Hvert af de fire hjørner skal have en lodret og en vandret streg, som ligger uden for arket
  const corners = (x0, x1, y0, y1) => [x0, x1].every((x) => V.some((v) => near(v.at, x) && v.from >= y1 - slack) && V.some((v) => near(v.at, x) && v.to <= y0 + slack))
    && [y0, y1].every((y) => H.some((h) => near(h.at, y) && h.from >= x1 - slack) && H.some((h) => near(h.at, y) && h.to <= x0 + slack));
  const find = (w, h) => {
    for (const [x0, x1] of pairs(V, w)) for (const [y0, y1] of pairs(H, h)) if (corners(x0, x1, y0, y1)) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    return null;
  };
  for (const s of SHEETS) for (const [w, h] of [[s.w, s.h], [s.h, s.w], [s.w, s.h / 2]]) { const hit = find(w, h); if (hit) return hit; }
  return V.length + H.length < 400 ? find() : null;
}

// Finder arket på siden: først PDF'ens TrimBox, så de tegnede klippehjørner og til sidst selve siden.
// Returnerer mål i punkter fra sidens nederste venstre hjørne.
export function findSheet(page, lines) {
  const box = (b) => ({ x: b.x, y: b.y, w: b.width, h: b.height });
  const media = box(page.getMediaBox()), near = (a, b, tol = 0.7) => Math.abs(a / MM - b) <= tol;
  const trim = box(page.getTrimBox()), marks = cropMarks(lines);
  const smaller = trim.w < media.w - MM || trim.h < media.h - MM;
  const BY = { trim: T("Målt efter klippemålet i PDF'en (TrimBox)."), marks: T("Målt mellem klippehjørnerne."), page: T("Målt på hele siden, fordi filen ikke har klippehjørner.") };
  const options = [smaller && [BY.trim, trim], marks && [BY.marks, marks], [BY.page, media]].filter(Boolean);
  for (const [by, b] of options) {
    for (const s of SHEETS) {
      if (near(b.w, s.w) && near(b.h, s.h)) return { s, media, by, x: b.x, y: b.y, w: b.w, h: b.h };
      if (near(b.w, s.h) && near(b.h, s.w)) return { s, turned: true };
      if (near(b.w, s.w) && near(b.h, s.h / 2)) return { s, half: true };
    }
  }
  const template = T("Målt ud fra pladsen i vores skabelon."), middle = T("Målt fra midten af siden, fordi filen ikke har klippehjørner.");
  for (const b of smaller ? [trim, media] : [media]) for (const s of SHEETS) if (near(b.w, s.page[0], 1) && near(b.h, s.page[1], 1)) {
    return { s, media, by: template, x: b.x + s.page[2] * MM, y: b.y + b.h - (s.page[3] + s.h) * MM, w: s.w * MM, h: s.h * MM };
  }
  // Uden klippemål: arket ligger midt på siden med lige meget luft hele vejen rundt eller 3 mm foroven og forneden
  if (!smaller && !marks) for (const s of SHEETS) {
    const dx = media.w / MM - s.w, dy = media.h / MM - s.h;
    if (dx > -0.7 && dy > 0 && dy <= 60 && (Math.abs(dx - dy) <= 1 || (dx < 0.7 && Math.abs(dy - 6) <= 0.7))) {
      return { s, media, by: middle, x: media.x + (dx / 2) * MM, y: media.y + (dy / 2) * MM, w: s.w * MM, h: s.h * MM };
    }
  }
  const [by, b] = options[0];
  return { by, size: `${nf(b.w / MM, 1)} x ${nf(b.h / MM, 1)} mm` };
}

// Måler på det tegnede billede, om der er farve et sted. Mål i mm fra arkets øverste venstre hjørne.
function sampler(canvas, sheet, scale, view) {
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const px = (x) => Math.round((sheet.x - view.x) * scale + x * MM * scale);
  const py = (y) => Math.round((view.y + view.h - sheet.y - sheet.h) * scale + y * MM * scale);
  const area = (x0, y0, x1, y1, test) => {
    const X = px(x0), Y = py(y0), w = Math.max(1, px(x1) - X), h = Math.max(1, py(y1) - Y);
    const d = g.getImageData(X, Y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2])) n++;
    return n / (w * h);
  };
  const ink = (r, gr, b) => r < 247 || gr < 247 || b < 247;
  const dark = (r, gr, b) => r < 90 && gr < 90 && b < 90;
  return { px, py, ink: (...a) => area(...a, ink), dark: (...a) => area(...a, dark) };
}

export const known = (text) => Object.assign(new Error(text), { known: true });
let pdfjs, pdflib;
export async function load(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!String.fromCharCode(...bytes.subarray(0, 1024)).includes("%PDF")) throw known(T("Filen er ikke en PDF. Gem eller eksportér den som PDF, og prøv igen."));
  [pdfjs, pdflib] = await Promise.all([pdfjs || import("/js/pdf/pdf.min.mjs"), pdflib || import("/js/pdf/pdf-lib.esm.min.js")]);
  pdfjs.GlobalWorkerOptions.workerSrc = "/js/pdf/pdf.worker.min.mjs";
  let doc;
  try {
    doc = await pdflib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    throw known(/encrypt/i.test(e.message) ? T("PDF'en er låst med en adgangskode eller rettigheder. Gem den uden beskyttelse, og prøv igen.") : T("PDF'en kan ikke læses. Eksportér den igen, og prøv en gang til."));
  }
  const open = () => pdfjs.getDocument({ data: bytes.slice(), wasmUrl: "/js/pdf/wasm/", iccUrl: "/js/pdf/iccs/", isEvalSupported: false }).promise;
  return { doc, open, pdflib };
}

export const hasSeed = (text) => /NL[-–—]?\d{5,}/i.test(text.replace(/\s+/g, ""));
export const hasLot = (text) => /lot[.:]*(nr|no|n°|num)/i.test(text.replace(/\s+/g, ""));
async function test(file) {
  const out = [];
  const add = (state, title, text) => out.push({ state, title, text });
  const { doc, open: openPdf } = await load(file);
  const page = doc.getPage(0), found = await inspect(pdflib, doc, page), sheet = findSheet(page, found.lines);

  // Størrelse
  if (sheet.x === undefined) {
    if (sheet.turned) add("fejl", T("Størrelse"), T("Arket ligger ned. Vend det, så det er {0} mm bredt og {1} mm højt.", nf(sheet.s.w), nf(sheet.s.h)));
    else if (sheet.half) add("fejl", T("Størrelse"), T("Filen har kun én side af posen. Forside og bagside skal ligge på samme ark på {0} x {1} mm.", nf(sheet.s.w), nf(sheet.s.h)));
    else add("fejl", T("Størrelse"), `${T("Arket er {0}. Det skal have et af disse mål: {1}.", sheet.size, SIZES)} ${sheet.by}`);
  } else add("ok", T("Størrelse"), `${T("Passer til frøposen på {0}.", num(sheet.s.name))} ${sheet.by}`);
  if (doc.getPageCount() > 1) add("fejl", T("Antal sider"), T("Filen har {0} sider. Forside og bagside skal ligge på én side. Her er kun side 1 testet.", doc.getPageCount()));

  // Farver
  const wrong = [["rgb", "RGB"], ["lab", "Lab"]].filter(([k]) => found.colours.has(k)).map(([, n]) => n);
  const spots = [...found.spots].filter((s) => !DIE.test(s)), odd = spots.filter((s) => !/pantone|\bpms\b/i.test(s));
  if (wrong.length) add("fejl", T("Farver"), T("Filen bruger {0}. Lav farverne om til CMYK eller PANTONE.", wrong.join(" + ")));
  else if (odd.length) add("tjek", T("Farver"), T("Filen har specialfarver, som ikke hedder PANTONE: {0}. Lav dem om til CMYK, eller vælg en PANTONE-farve.", odd.join(", ")));
  else add("ok", T("Farver"), spots.length ? `CMYK + ${spots.join(", ")}` : T("Alle farver er i CMYK."));
  if (found.colours.has("ukendt")) add("tjek", T("Ukendt farverum"), T("Mindst ét billede har et farverum, som testen ikke kan læse. Tjek selv, at det er CMYK."));

  // Billeder
  const low = found.images.filter((i) => i.dpi < MIN_DPI - 0.5);
  if (low.length) add("fejl", T("Billeder"), T("Antal billeder med for lav opløsning: {0}. Det laveste er {1} DPI. Kravet er mindst {2} DPI. De er vist med rød ramme.", low.length, Math.round(Math.min(...low.map((i) => i.dpi))), MIN_DPI));
  else if (found.images.length) add("ok", T("Billeder"), T("Antal billeder: {0}. Laveste opløsning er {1} DPI.", found.images.length, Math.round(Math.min(...found.images.map((i) => i.dpi)))));
  else add("ok", T("Billeder"), T("Der er ingen billeder i filen, kun tekst og tegning."));

  // Tegn siden, så kanterne kan måles
  const pdf = await openPdf();
  const p = await pdf.getPage(1);
  const content = (await p.getTextContent()).items.map((i) => i.str);
  const b = p.view, view = { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
  const scale = Math.min(200 / 72, 4000 / Math.max(view.w, view.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(view.w * scale); canvas.height = Math.ceil(view.h * scale);
  await p.render({ canvas, viewport: p.getViewport({ scale, rotation: 0 }), background: "#ffffff" }).promise;

  // Hjælpelinjer
  const layer = found.layers.find((l) => DIE.test(l)), spot = [...found.spots].find((s) => DIE.test(s));
  if (layer || spot || GUIDES.test(content.join(" "))) add("fejl", T("Hjælpelinjer"), layer ? T("Laget \"{0}\" er stadig i filen. Slet det, før I eksporterer.", layer) : spot ? T("Stansefarven \"{0}\" er stadig i filen. Slet hjælpelinjerne, før I eksporterer.", spot) : T("Skabelonens hjælpetekster er stadig i filen. Slet laget STANS, før I eksporterer."));
  else add("ok", T("Hjælpelinjer"), T("Vi fandt ikke lag eller hjælpetekster fra skabelonen."));

  let spotted = false;
  if (sheet.x !== undefined) {
    const s = sheet.s, m = sampler(canvas, sheet, scale, view), W = sheet.w / MM, H = sheet.h / MM;
    const left = m.ink(0.4, 0.5, 3.7, H - 0.5), right = m.ink(W - 3.7, 0.5, W - 0.4, H - 0.5);
    if (left > 0.002 || right > 0.002) add("tjek", T("Hvid kant i siderne"), `${left > 0.002 && right > 0.002 ? T("Der er tryk i den hvide kant i begge sider.") : left > 0.002 ? T("Der er tryk i den hvide kant i venstre side.") : T("Der er tryk i den hvide kant i højre side.")} ${T("Der skal være 4 mm hvid kant i hver side. Ved oplag under 10.000 stk. kan vi nogle gange trykke helt ud til kanten. Spørg os først, om det kan godkendes: info@promoseeds.flowers.")}`);
    else add("ok", T("Hvid kant i siderne"), T("De 4 mm i hver side er fri for tryk."));

    // Når farven når kanten, skal den fortsætte 3 mm ud
    const room = Math.min((sheet.media.y + sheet.media.h - sheet.y - sheet.h) / MM, (sheet.y - sheet.media.y) / MM);
    const bad = [], edges = [["foroven", 0.1, 0.5, -2.7, -2.3], ["forneden", H - 0.5, H - 0.1, H + 2.3, H + 2.7]];
    let any = false;
    for (const [label, a0, a1, b0, b1] of edges) {
      const inside = m.ink(6.5, a0, W - 4.5, a1);
      if (inside > 0.3) { any = true; if (room < 2.8 || m.ink(6.5, b0, W - 4.5, b1) < inside * 0.8) bad.push(label); }
    }
    if (bad.length) add("fejl", T("Beskæring"), bad.length > 1 ? T("Baggrunden går ikke 3 mm ud over kanten foroven og forneden.") : bad[0] === "foroven" ? T("Baggrunden går ikke 3 mm ud over kanten foroven.") : T("Baggrunden går ikke 3 mm ud over kanten forneden."));
    else if (any) add("ok", T("Beskæring"), T("Baggrunden går 3 mm ud over kanten."));
    else add("ok", T("Beskæring"), T("Der er ingen baggrundsfarve, som går helt til kanten."));

    spotted = m.dark(4.4, 0.3, 5.6, 6.6) > 0.85;
    if (spotted) add("ok", T("Sort markering"), T("Den sorte markering på 2 x 10 mm er på plads øverst til venstre."));
    else add("fejl", T("Sort markering"), T("Den sorte markering på 2 x 10 mm mangler øverst til venstre på bagsiden. Den ligger i skabelonen."));
  }

  // Sort tekst
  if (found.rich) add("fejl", T("Sort tekst"), T("Noget af den sorte tekst er blandet af flere farver. Brug ren 100% sort."));
  else if (found.noOverprint) add("fejl", T("Sort tekst"), T("Den sorte tekst er 100% sort, men ikke sat til overprint."));
  else if (found.blackText) add("ok", T("Sort tekst"), T("100% sort og sat til overprint."));
  else add("tjek", T("Sort tekst"), T("Vi fandt ingen sort tekst. Er teksten lavet om til kurver, så tjek selv, at den er 100% sort og sat til overprint."));

  // Skrifter
  const missing = [...found.fonts].filter(([, ok]) => !ok).map(([n]) => n);
  if (missing.length) add("fejl", T("Skrifter"), T("Disse skrifter er ikke lagt ind i filen: {0}. Indlejr dem, eller lav teksten om til kurver.", missing.join(", ")));
  else add("ok", T("Skrifter"), found.fonts.size ? T("Alle skrifter er lagt ind i filen.") : T("Al tekst er lavet om til kurver."));

  // Frøkodelinje
  // Linjen må stå hvor som helst og vende alle veje. Mellemrum fjernes, fordi teksten kan være delt op i stumper.
  const text = content.join(""), seed = hasSeed(text), lot = hasLot(text);
  if (seed && lot) add("ok", T("Frøkodelinje"), T("Linjen med NL-nummer og Lot nr. er med."));
  else add("tjek", T("Frøkodelinje"), `${seed ? T("Vi fandt NL-nummeret, men ikke Lot nr.") : lot ? T("Vi fandt Lot nr., men ikke NL-nummeret.") : T("Vi fandt hverken NL-nummer eller Lot nr.")} ${T("Linjen er lovpligtig, men må stå hvor som helst på posen. Er teksten lavet om til kurver, kan testen ikke læse den, så tjek selv, at den er med.")}`);
  if (found.unread) add("tjek", T("Ulæselig del"), T("En del af filen kunne ikke læses, så testen er ikke fuldstændig."));
  add("tjek", T("Det kan testen ikke se"), T("Læs selv teksten igennem, og husk plads på 51 x 10 mm til plantepas på bagsiden, hvis jeres frø kræver det."));
  // Har arket klippemål? Så skal det ikke placeres igen.
  const trim = page.getTrimBox(), media = page.getMediaBox();
  const marked = sheet.x !== undefined && (trim.width < media.width - MM || trim.height < media.height - MM || Boolean(cropMarks(found.lines)));
  return { out, canvas, sheet, view, scale, low, pages: doc.getPageCount(), marked, spotted, seed: seed && lot, rgb: wrong.length > 0 };
}

function draw({ canvas, sheet, view, scale, low }) {
  const c = $("billede"), g = c.getContext("2d");
  // Vis arket med lidt luft omkring, ellers hele siden
  const pad = 8 * MM, on = sheet.x !== undefined;
  const v = on ? { x: Math.max(view.x, sheet.x - pad), y: Math.max(view.y, sheet.y - pad) } : { x: view.x, y: view.y };
  const X1 = on ? Math.min(view.x + view.w, sheet.x + sheet.w + pad) : view.x + view.w, Y1 = on ? Math.min(view.y + view.h, sheet.y + sheet.h + pad) : view.y + view.h;
  const w = (X1 - v.x) * scale, h = (Y1 - v.y) * scale;
  c.width = w; c.height = h;
  g.drawImage(canvas, (v.x - view.x) * scale, (view.y + view.h - Y1) * scale, w, h, 0, 0, w, h);
  const rect = (x, y, rw, rh, colour, dash = []) => { g.strokeStyle = colour; g.lineWidth = Math.max(2, w / 260); g.setLineDash(dash); g.strokeRect((x - v.x) * scale, (Y1 - y - rh) * scale, rw * scale, rh * scale); };
  if (on) {
    const s = sheet.s, side = ((s.w - s.print) / 2) * MM;
    rect(sheet.x, sheet.y, sheet.w, sheet.h, "#1565C0");
    rect(sheet.x, sheet.y, sheet.w, sheet.h / 2, "#1565C0", [12, 8]);
    rect(sheet.x + side, sheet.y - 3 * MM, sheet.w - 2 * side, sheet.h + 6 * MM, "#E07A1F", [14, 8]);
  }
  for (const i of low) rect(i.box[0], i.box[1], i.box[2] - i.box[0], i.box[3] - i.box[1], "#D11A1A");
}

const LABEL = { ok: "OK", fejl: T("Skal rettes"), tjek: T("Tjek selv") }, ORDER = { fejl: 0, tjek: 1, ok: 2 };
let turn = 0;
const problem = (e) => { console.error(e); $("status").textContent = e.known ? e.message : T("Testen gik i stå. Prøv at eksportere PDF'en igen, eller skriv til os."); };
// made: filen er lavet her på siden og kan hentes
export async function start(file, made = false) {
  if (!file) return;
  const mine = ++turn;
  $("resultat").hidden = true;
  $("hentet").hidden = !made;
  if (!made) $("klar").hidden = $("tilret").hidden = true;
  $("status").textContent = T("Tester {0} …", file.name);
  try {
    const r = await test(file);
    if (mine !== turn) return;
    const errors = r.out.filter((o) => o.state === "fejl").length;
    $("dom").textContent = errors ? T("Antal ting, der skal rettes: {0}", errors) : r.out.filter((o) => o.state === "tjek").length > 1 ? T("Ingen fejl, men tjek selv punkterne herunder") : T("Filen overholder de krav, vi kan teste");
    $("punkter").replaceChildren(...r.out.sort((a, b) => ORDER[a.state] - ORDER[b.state]).map((o) => {
      const li = document.createElement("li"), tag = document.createElement("span"), t = document.createElement("strong"), p = document.createElement("p");
      tag.className = `maerke ${o.state}`; tag.textContent = LABEL[o.state]; t.textContent = o.title; p.textContent = o.text;
      li.append(tag, t, p);
      return li;
    }));
    $("resultat").hidden = false;
    draw(r);
    $("status").textContent = T("{0} er testet.", file.name);
    if (made) return;
    if (r.pages > 1 || !r.marked || !r.seed || r.rgb) await open([file], r);
    else { $("tilret").hidden = false; $("tilret").onclick = () => { $("tilret").hidden = true; open([file], r).catch(problem); }; }
  } catch (e) {
    if (mine === turn) problem(e);
  }
}
// Én fil testes. To filer er forside og bagside, som først skal samles.
async function choose(list) {
  const files = [...list];
  if (files.length < 2) return start(files[0]);
  if (files.length > 2) { $("status").textContent = T("Vælg højst to filer: forsiden og bagsiden."); return; }
  turn++;
  $("resultat").hidden = $("klar").hidden = $("tilret").hidden = true;
  $("status").textContent = T("Åbner filerne …");
  try { await open(files); $("status").textContent = T("Filerne er sat sammen. Tjek placeringen herunder, og lav trykfilen."); } catch (e) { problem(e); }
}
// rgb-cmyk.js bruges også af designværktøjet, hvor felterne ikke er på siden
const zone = $("zone");
$("fil")?.addEventListener("change", (e) => { choose(e.target.files); e.target.value = ""; });
zone?.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
zone?.addEventListener("dragleave", () => zone.classList.remove("over"));
zone?.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); choose(e.dataTransfer.files); });
